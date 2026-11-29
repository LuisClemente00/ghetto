import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const inQuietHours=(start,end)=>{
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date()).split(":").map(Number);
  const now=parts[0]*60+parts[1],[sh,sm]=String(start||"23:00").slice(0,5).split(":").map(Number),[eh,em]=String(end||"08:00").slice(0,5).split(":").map(Number);
  const s=sh*60+sm,e=eh*60+em;
  return s===e?true:s<e?now>=s&&now<e:now>=s||now<e;
};
export default async request=>{
  if(request.method!=="POST")return json({error:"Método no permitido."},405);
  const {SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT}=process.env;
  if(!SUPABASE_URL||!SUPABASE_ANON_KEY||!SUPABASE_SERVICE_ROLE_KEY)return json({error:"Servidor no configurado."},503);
  if(!VAPID_PUBLIC_KEY||!VAPID_PRIVATE_KEY||!VAPID_SUBJECT)return json({error:"push_not_configured"},503);
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"Sesión no válida."},401);
  const userClient=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser(token);
  if(authError||!user)return json({error:"Sesión no válida."},401);
  let body;try{body=await request.json()}catch{return json({error:"Solicitud no válida."},400)}
  const groupId=String(body.groupId||""),messageId=String(body.messageId||"");
  if(!groupId||!messageId)return json({error:"Faltan datos del mensaje."},400);
  const admin=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
  const [{data:profile},{data:message},{data:group},{data:members}]=await Promise.all([
    admin.from("profiles").select("is_active,display_name").eq("id",user.id).maybeSingle(),
    admin.from("messages").select("id,group_id,user_id,content").eq("id",messageId).eq("group_id",groupId).maybeSingle(),
    admin.from("groups").select("name").eq("id",groupId).maybeSingle(),
    admin.from("group_members").select("user_id").eq("group_id",groupId)
  ]);
  if(!profile?.is_active||!message||message.user_id!==user.id||!members?.some(m=>m.user_id===user.id))return json({error:"No autorizado."},403);
  const recipientIds=(members||[]).map(m=>m.user_id).filter(id=>id!==user.id);
  if(!recipientIds.length)return json({ok:true,sent:0});
  const [{data:subscriptions},{data:settings}]=await Promise.all([
    admin.from("push_subscriptions").select("user_id,endpoint,subscription").in("user_id",recipientIds),
    admin.from("group_user_settings").select("user_id,is_muted,quiet_hours_enabled,quiet_hours_start,quiet_hours_end").eq("group_id",groupId).in("user_id",recipientIds)
  ]);
  const settingByUser=new Map((settings||[]).map(s=>[s.user_id,s]));
  const recipients=(subscriptions||[]).filter(s=>{
    const pref=settingByUser.get(s.user_id);
    return !pref?.is_muted&&!(pref?.quiet_hours_enabled&&inQuietHours(pref.quiet_hours_start,pref.quiet_hours_end));
  });
  if(!recipients.length)return json({ok:true,sent:0});
  webpush.setVapidDetails(VAPID_SUBJECT,VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY);
  const payload=JSON.stringify({title:group?.name||"Ghetto",body:(message.content||"Ha compartido un archivo").slice(0,140),url:"/?group="+encodeURIComponent(groupId),tag:"ghetto-"+groupId});
  let sent=0,removed=0;
  await Promise.all(recipients.map(async row=>{
    try{await webpush.sendNotification(row.subscription,payload,{TTL:60*60});sent++}
    catch(error){if(error.statusCode===404||error.statusCode===410){await admin.from("push_subscriptions").delete().eq("endpoint",row.endpoint);removed++}else console.error("[push] delivery failed",error.statusCode||error.message)}
  }));
  return json({ok:true,sent,removed});
};
