import { createClient } from "@supabase/supabase-js";

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const env=()=>({url:process.env.SUPABASE_URL,anon:process.env.SUPABASE_ANON_KEY,key:process.env.SUPABASE_SERVICE_ROLE_KEY});
async function authorize(request){
  const {url,anon,key}=env(); if(!url||!anon||!key)throw new Error("server_config");
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)throw new Error("unauthorized");
  const client=createClient(url,anon,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data,error}=await client.auth.getUser(token);
  if(error||!data.user)throw new Error("unauthorized");
  const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:profile,error:profileError}=await admin.from("profiles").select("id,role,is_active").eq("id",data.user.id).maybeSingle();
  if(profileError||profile?.role!=="admin"||!profile?.is_active)throw new Error("forbidden");
  return {admin,user:data.user};
}
async function log(admin,actor,action,target=null,details={}){
  await admin.from("activity_logs").insert({actor_id:actor,target_user_id:target,action,details});
}
export default async request=>{
  if(!["GET","POST"].includes(request.method))return json({error:"Método no permitido."},405);
  let context;
  try{context=await authorize(request)}catch(error){return json({error:error.message==="forbidden"?"No tienes permisos de administrador.":error.message==="unauthorized"?"Sesión no válida.":"Servidor no configurado."},error.message==="forbidden"?403:error.message==="unauthorized"?401:503)}
  const {admin,user}=context;
  if(request.method==="GET"){
    const [{data:profiles,error:pErr},{data:invites,error:iErr},{data:logs,error:lErr},{data:authUsers,error:aErr}]=await Promise.all([
      admin.from("profiles").select("id,display_name,status,role,is_active,last_seen_at,created_at").order("created_at",{ascending:false}),
      admin.from("invites").select("id,created_at,expires_at,redeemed_at,redeemed_by,created_by").order("created_at",{ascending:false}).limit(100),
      admin.from("activity_logs").select("id,actor_id,target_user_id,group_id,action,details,created_at").order("created_at",{ascending:false}).limit(80),
      admin.auth.admin.listUsers({page:1,perPage:1000})
    ]);
    if(pErr||iErr||lErr||aErr)return json({error:"No se pudo cargar el panel de administración."},500);
    const emailById=new Map((authUsers.users||[]).map(u=>[u.id,u.email||""]));
    return json({
      users:(profiles||[]).map(p=>({...p,email:emailById.get(p.id)||""})),
      invites:invites||[],
      activity:(logs||[]).map(row=>({...row,actor_name:profiles?.find(p=>p.id===row.actor_id)?.display_name||"Sistema",target_name:profiles?.find(p=>p.id===row.target_user_id)?.display_name||""}))
    });
  }
  let input;try{input=await request.json()}catch{return json({error:"Solicitud no válida."},400)}
  const action=String(input.action||"");
  const targetId=String(input.userId||"");
  if(["block","unblock","delete","set_role"].includes(action)){
    if(!targetId)return json({error:"Falta el usuario."},400);
    if(targetId===user.id&&["block","delete","set_role"].includes(action))return json({error:"No puedes bloquearte, eliminarte o cambiar tu propio rol."},400);
    const {data:target,error:targetError}=await admin.from("profiles").select("id,role,is_active,display_name").eq("id",targetId).maybeSingle();
    if(targetError||!target)return json({error:"No se encontró ese usuario."},404);
    if(action==="block"||action==="unblock"){
      if(action==="block"&&target.role==="admin"){const {count}=await admin.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("is_active",true);if((count||0)<=1)return json({error:"No puedes bloquear al último administrador activo."},409)}
      const active=action==="unblock";
      const {error}=await admin.from("profiles").update({is_active:active}).eq("id",targetId);
      if(error)return json({error:"No se pudo actualizar el estado de la cuenta."},500);
      await log(admin,user.id,active?"user_unblocked":"user_blocked",targetId,{name:target.display_name});
      return json({ok:true});
    }
    if(action==="set_role"){
      const role=input.role==="admin"?"admin":"member";
      if(target.role==="admin"&&role!=="admin"){
        const {count}=await admin.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("is_active",true);
        if((count||0)<=1)return json({error:"No puedes quitar el último administrador activo."},409);
      }
      const {error}=await admin.from("profiles").update({role}).eq("id",targetId);
      if(error)return json({error:"No se pudo cambiar el rol."},500);
      await log(admin,user.id,"user_role_changed",targetId,{role});
      return json({ok:true});
    }
    const {count}=await admin.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("is_active",true);
    if(target.role==="admin"&&(count||0)<=1)return json({error:"No puedes eliminar el último administrador activo."},409);
    const {data:ownedFiles,error:fileLookupError}=await admin.rpc("ghetto_user_storage_objects",{_user_id:targetId});
    if(fileLookupError)return json({error:"No se pudieron preparar los archivos de esta cuenta para su eliminación."},500);
    const byBucket=new Map();
    for(const file of ownedFiles||[]){if(!byBucket.has(file.bucket_id))byBucket.set(file.bucket_id,[]);byBucket.get(file.bucket_id).push(file.name)}
    for(const [bucket,names] of byBucket){
      for(let offset=0;offset<names.length;offset+=100){
        const {error:removeError}=await admin.storage.from(bucket).remove(names.slice(offset,offset+100));
        if(removeError)return json({error:"No se pudieron eliminar todos los archivos de esta cuenta. La cuenta no se ha eliminado."},500);
      }
      if(bucket==="group-avatars"){
        const {error:clearError}=await admin.from("groups").update({avatar_path:null}).in("avatar_path",names);
        if(clearError)console.warn("[admin] Could not clear deleted group avatar paths",clearError.message);
      }
    }
    await log(admin,user.id,"user_deleted",targetId,{name:target.display_name,storage_files_removed:(ownedFiles||[]).length});
    const {error}=await admin.auth.admin.deleteUser(targetId);
    if(error)return json({error:"No se pudo eliminar la cuenta. Comprueba si quedan archivos asociados."},500);
    return json({ok:true});
  }
  if(action==="revoke_invite"){
    const inviteId=String(input.inviteId||"");
    const {data,error}=await admin.from("invites").update({expires_at:new Date().toISOString()}).eq("id",inviteId).is("redeemed_at",null).select("id").maybeSingle();
    if(error||!data)return json({error:"La invitación ya se utilizó o no existe."},409);
    await log(admin,user.id,"invite_revoked",null,{invite_id:inviteId});
    return json({ok:true});
  }
  return json({error:"Acción desconocida."},400);
};
