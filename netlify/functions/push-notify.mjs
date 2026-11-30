import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const inQuietHours=(start,end)=>{
  const [h,m]=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date()).split(":").map(Number);
  const now=h*60+m,[sh,sm]=String(start||"23:00").slice(0,5).split(":").map(Number),[eh,em]=String(end||"08:00").slice(0,5).split(":").map(Number),s=sh*60+sm,e=eh*60+em;
  return s===e?true:s<e?now>=s&&now<e:now>=s||now<e;
};
export default async request=>{
  if(request.method!=="POST")return json({error:"Método no permitido."},405);
  const {SUPABASE_URL,SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY,VAPID_SUBJECT}=process.env;
  if(!SUPABASE_URL||!SUPABASE_ANON_KEY||!SUPABASE_SERVICE_ROLE_KEY)return json({error:"Servidor no configurado."},503);
  if(!VAPID_PUBLIC_KEY||!VAPID_PRIVATE_KEY||!VAPID_SUBJECT)return json({error:"push_not_configured"},503);
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");if(!token)return json({error:"Sesión no válida."},401);
  const userClient=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser(token);if(authError||!user)return json({error:"Sesión no válida."},401);
  let body;try{body=await request.json()}catch{return json({error:"Solicitud no válida."},400)}
  const groupId=String(body.groupId||""),type=body.type==="group_added"?"group_added":"message",messageId=String(body.messageId||""),targetUserId=String(body.targetUserId||"");
  if(!groupId||(type==="message"&&!messageId)||(type==="group_added"&&!targetUserId))return json({error:"Faltan datos."},400);
  const admin=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
  const [{data:profile},{data:group},{data:members},{data:membership},{data:message}]=await Promise.all([
    admin.from("profiles").select("is_active,display_name,role").eq("id",user.id).maybeSingle(),
    admin.from("groups").select("name,created_by").eq("id",groupId).maybeSingle(),
    admin.from("group_members").select("user_id,role").eq("group_id",groupId),
    admin.from("group_members").select("role").eq("group_id",groupId).eq("user_id",user.id).maybeSingle(),
    type==="message"?admin.from("messages").select("id,group_id,user_id,content").eq("id",messageId).eq("group_id",groupId).maybeSingle():Promise.resolve({data:null})
  ]);
  if(!profile?.is_active||!group)return json({error:"No autorizado."},403);
  let recipientIds=[];
  if(type==="message"){
    if(!message||message.user_id!==user.id||(!membership&&profile.role!=="admin"))return json({error:"No autorizado."},403);
    recipientIds=(members||[]).map(m=>m.user_id).filter(id=>id!==user.id);
  }else{
    const canManage=profile.role==="admin"||group.created_by===user.id||["owner","admin"].includes(membership?.role);
    if(!canManage||(members||[]).every(m=>m.user_id!==targetUserId))return json({error:"No autorizado."},403);
    recipientIds=[targetUserId];
  }
  if(!recipientIds.length)return json({ok:true,sent:0});
  const [{data:activeProfiles},{data:settings}]=await Promise.all([
    admin.from("profiles").select("id,role").in("id",recipientIds).eq("is_active",true),
    admin.from("group_user_settings").select("user_id,is_muted,quiet_hours_enabled,quiet_hours_start,quiet_hours_end").eq("group_id",groupId).in("user_id",recipientIds)
  ]);
  const activeIds=(activeProfiles||[]).map(p=>p.id);
  const {data:subscriptions}=activeIds.length?await admin.from("push_subscriptions").select("user_id,endpoint,subscription").in("user_id",activeIds):{data:[]};
  const settingByUser=new Map((settings||[]).map(s=>[s.user_id,s]));
  const recipients=(subscriptions||[]).filter(s=>{const pref=settingByUser.get(s.user_id);return !pref?.is_muted&&!(pref?.quiet_hours_enabled&&inQuietHours(pref.quiet_hours_start,pref.quiet_hours_end))});
  if(!recipients.length)return json({ok:true,sent:0});
  webpush.setVapidDetails(VAPID_SUBJECT,VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY);
  const {data:messageNotifications}=type==="message"?await admin.from("notifications").select("user_id,type").eq("message_id",messageId):{data:[]};
  const notificationTypeByUser=new Map((messageNotifications||[]).map(row=>[row.user_id,row.type]));
  const text=type==="group_added"?"Ahora formas parte de "+(group.name||"un grupo de Ghetto"):(message.content||"Ha compartido un archivo").slice(0,140);
  let sent=0,removed=0;
  const unreadCountByUser=new Map();
  async function getUnreadCount(userId){
    if(!unreadCountByUser.has(userId)){
      unreadCountByUser.set(userId,(async()=>{
        const {data,error}=await admin.rpc("ghetto_unread_message_count",{p_user_id:userId});
        if(error){console.error("[push] unread count failed",error.message);return null}
        const count=Number(data);
        return Number.isSafeInteger(count)&&count>=0?count:null;
      })());
    }
    return unreadCountByUser.get(userId);
  }
  await Promise.all(recipients.map(async row=>{
    const mention=notificationTypeByUser.get(row.user_id)==="mention";
    const title=type==="group_added"?"Te han añadido a un grupo":mention?"Te han mencionado en "+(group.name||"Ghetto"):(group.name||"Ghetto");
    const payloadData={title,body:text,url:"/?group="+encodeURIComponent(groupId),tag:"ghetto-"+groupId};
    const unreadCount=await getUnreadCount(row.user_id);
    if(unreadCount!==null)payloadData.unreadCount=unreadCount;
    const payload=JSON.stringify(payloadData);
    try{await webpush.sendNotification(row.subscription,payload,{TTL:3600});sent++}
    catch(error){if(error.statusCode===404||error.statusCode===410){await admin.from("push_subscriptions").delete().eq("endpoint",row.endpoint);removed++}else console.error("[push] delivery failed",error.statusCode||error.message)}
  }));
  return json({ok:true,sent,removed});
};
