import { createClient } from '@supabase/supabase-js';

let chats=[];let activeId=null;let editingGroupId=null;let pendingFiles=[];let toastTimer;let supabase=null;let session=null;let profile=null;let realtimeChannel=null;let authMode='login';let authReady=false;let profilePreviewUrl=null;let groupPhotoPreviewUrl=null;const avatarUrlCache=new Map(),groupAvatarUrlCache=new Map(),attachmentUrlCache=new Map();const inviteFromUrl=new URLSearchParams(location.search).get('invite');let authRecoveryMode=new URLSearchParams(location.search).get('reset')==='1'||new URLSearchParams(location.hash.slice(1)).get('type')==='recovery';
const $=id=>document.getElementById(id);const app=document.querySelector('.app-shell');
function active(){return chats.find(c=>c.id===activeId)||chats[0]||{id:null,name:'Tus grupos',sub:'Crea un grupo o pide acceso',avatar:'GH',kind:'avatar-group',people:[],messages:[],description:'',myRole:null}}
function isAppAdmin(){return String(profile?.role||'').toLowerCase()==='admin'&&profile?.is_active===true}
function renderList(){
  const term=$('search').value.toLowerCase();
  $('chat-list').innerHTML=chats.filter(c=>`${c.name} ${c.sub}`.toLowerCase().includes(term)).map(c=>{
    const last=c.messages[c.messages.length-1];
    const preview=last?.attachments?.length?`📎 ${last.attachments[0].name}${last.attachments.length>1?` y ${last.attachments.length-1} más`:''}`:last?.text||c.description||'Empieza la conversación';
    return `<div class="chat-item ${c.id===activeId?'active':''}" data-id="${esc(c.id)}"><div class="avatar ${esc(c.kind)}">${avatarContent(c.avatar,c.avatarUrl)}</div><div class="chat-copy"><div class="chat-top"><strong>${esc(c.name)}</strong><span class="chat-time">${esc(last?.time||c.time||'')}</span></div><div class="chat-bottom"><span class="chat-preview">${last?.mine?'Tú: ':''}${esc(preview)}</span>${c.unread?`<span class="unread">${c.unread}</span>`:''}</div></div></div>`
  }).join('')||`<div class="empty">${session?'Aún no tienes grupos. Pulsa + para crear uno.':'Inicia sesión para ver tus grupos.'}</div>`;
  document.querySelectorAll('.chat-item').forEach(el=>el.addEventListener('click',()=>selectChat(el.dataset.id)))
}
function renderHeader(){const c=active();$('conversation-header').innerHTML=`<button class="icon-button mobile-back" id="back" aria-label="Volver a chats"><svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></button><div class="avatar ${esc(c.kind)}">${avatarContent(c.avatar,c.avatarUrl)}</div><div class="head-copy"><strong>${esc(c.name)}</strong><span>${esc(c.sub)}</span></div><div class="head-actions"><button class="icon-button" id="info-button" aria-label="Información del chat" title="Información">···</button></div>`;$('back')?.addEventListener('click',()=>app.classList.remove('chat-open'));$('info-button')?.addEventListener('click',()=>{if(window.matchMedia('(max-width: 1080px)').matches)$('details').classList.add('mobile-open');else $('details').scrollIntoView({behavior:'smooth'})})}
function canManageGroup(c=active()){return Boolean(isAppAdmin()||c?.myRole==='owner'||c?.myRole==='admin')}
function renderDetails(){
  const c=active(),people=c.people||[];
  const members=people.map(p=>`<div class="member"><div class="avatar ${esc(p[1])}">${avatarContent(p[0],p[5])}</div><div><strong>${esc(p[2])}</strong><small>${esc(p[3])}</small></div></div>`).join('');
  const actions=`<button class="detail-action" data-toast="La búsqueda del historial llegará pronto"><span>⌕</span>Buscar</button>${isAppAdmin()?'<button class="detail-action" data-invite aria-label="Invitar a alguien"><span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 2.8-5.5 6.5-5.5 2.1 0 3.8.7 4.9 2"/><path d="M19 8v8M15 12h8"/></svg></span>Invitar</button>':''}${canManageGroup(c)?'<button class="detail-action" data-edit-group><span>✎</span>Editar</button><button class="detail-action" data-members><span>♙</span>Miembros</button>':''}`;
  $('details').innerHTML=`<div class="details-top"><strong>Información del grupo</strong><button class="icon-button" aria-label="Cerrar">×</button></div><div class="group-profile"><div class="avatar ${esc(c.kind)}">${avatarContent(c.avatar,c.avatarUrl)}</div><h2>${esc(c.name)}</h2><p>${esc(c.description||c.sub)}</p></div><div class="detail-actions">${actions}</div><section class="detail-section"><h3>Miembros · ${people.length}</h3>${members||'<div class="member"><strong>Aún no hay miembros</strong></div>'}</section>${supabase?'':'<section class="detail-section"><h3>Compartido</h3><div class="shared-item"><b>▧</b>Archivos</div><div class="shared-item"><b>▦</b>Enlaces</div><div class="shared-item"><b>♫</b>Audio</div></section>'}`;
  document.querySelectorAll('[data-toast]').forEach(el=>el.addEventListener('click',()=>toast(el.dataset.toast)));
  $('details').querySelector('[data-invite]')?.addEventListener('click',()=>createInvite());
  $('details').querySelector('[data-edit-group]')?.addEventListener('click',()=>openGroupDialog(c));
  $('details').querySelector('[data-members]')?.addEventListener('click',openMembersDialog);
  $('details').querySelector('.details-top .icon-button')?.addEventListener('click',()=>$('details').classList.remove('mobile-open'))
}
function renderMessages(){
  const c=active(),area=$('messages');
  if(!c.id){area.innerHTML='<div class="empty">Crea un grupo para empezar a conversar.</div>';return}
  area.innerHTML='<div class="day-divider">HOY</div>'+c.messages.map(m=>`<div class="message-row ${m.mine?'mine':''}">${m.mine?'':`<div class="avatar ${esc(m.kind)}">${avatarContent(m.initials,m.avatarUrl)}</div>`}<div class="bubble-wrap">${m.mine?'':`<div class="sender">${esc(m.who)}</div>`}${m.text&&m.text!=='Se compartió un archivo'?`<div class="bubble">${esc(m.text).replaceAll('\n','<br>')}</div>`:''}${(m.attachments||[]).map(renderAttachment).join('')}<div class="bubble-meta">${esc(m.time)}${m.mine?'　✓✓':''}</div></div>${m.mine?`<div class="avatar avatar-me">${avatarContent(m.initials,profile?.avatar_url)}</div>`:''}</div>`).join('');
  $('message-area').scrollTop=$('message-area').scrollHeight
}
function render(){renderList();renderHeader();renderDetails();renderMessages()}
function selectChat(id){activeId=id;const c=active();c.unread=0;render();app.classList.add('chat-open');if(supabase&&session)loadMessages(id)}
function esc(s=''){return String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
async function signedAvatar(path){if(!path||!supabase)return'';const cached=avatarUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('avatars').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir una foto de perfil:',error);return''}avatarUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
async function signedGroupAvatar(path){if(!path||!supabase)return'';const cached=groupAvatarUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('group-avatars').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir la imagen del grupo:',error);return''}groupAvatarUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
function avatarContent(initialsText,url){return url?`<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:esc(initialsText)}
async function signedAttachment(path){if(!path||!supabase)return'';const cached=attachmentUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('attachments').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir un archivo del chat:',error);return''}attachmentUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
function renderAttachment(a){if(!a?.url)return'';const name=esc(a.name||'Archivo'),url=esc(a.url),size=formatFileSize(a.size);if(a.type?.startsWith('image/'))return`<a class="attachment-image" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${name}"><img src="${url}" alt="${name}" loading="lazy"></a>`;const icon=a.type?.startsWith('video/')?'▶':a.type?.startsWith('audio/')?'♫':a.type==='application/pdf'?'PDF':'↧';return`<a class="attachment-file" href="${url}" target="_blank" rel="noopener noreferrer"><span class="attachment-file-icon">${icon}</span><span class="attachment-file-info"><strong>${name}</strong><small>${size}</small></span><span class="attachment-download">↓</span></a>`}
function formatFileSize(size=0){if(size<1024)return`${size} B`;if(size<1024*1024)return`${(size/1024).toFixed(0)} KB`;return`${(size/1024/1024).toFixed(1)} MB`}
function toast(s){const t=$('toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),3500)}
function setAuthMode(mode){authMode=mode;const registering=mode==='register',resetting=mode==='reset';$('display-name-wrap').hidden=!registering;$('invite-code-wrap').hidden=!registering;$('auth-email-wrap').hidden=resetting;$('auth-email').required=!resetting;$('auth-title').textContent=resetting?'Elige una contraseña':registering?'Te guardamos un sitio.':'Qué bueno verte.';$('auth-description').textContent=resetting?'Crea una contraseña nueva para entrar a Ghetto.':registering?'Crea tu cuenta con el código que te pasó el administrador.':'Entra a Ghetto para seguir la conversación.';$('auth-submit').textContent=resetting?'Guardar contraseña':registering?'Crear cuenta':'Entrar';$('auth-mode').hidden=resetting;$('auth-mode').textContent=registering?'Ya tienes cuenta? Entrar':'¿Tienes invitación? Crear cuenta';$('auth-forgot').hidden=mode!=='login';$('auth-password').autocomplete=registering||resetting?'new-password':'current-password';$('auth-error').textContent=''}
function showPasswordRecovery(){authRecoveryMode=true;authReady=false;profile=null;$('auth-gate').hidden=false;$('auth-form').hidden=false;$('auth-footnote').textContent='El enlace de recuperación es personal. No lo compartas con nadie.';setAuthMode('reset')}
function showSetupGate(title,description){$('auth-gate').hidden=false;$('auth-title').textContent=title;$('auth-description').textContent=description;$('auth-form').hidden=true;$('auth-mode').hidden=true;$('auth-footnote').textContent='Tus mensajes y datos solo aparecerán cuando la base de datos esté conectada.'}
async function handleAuthSession(next){
  session=next;
  if(!session){authReady=false;profile=null;chats=[];activeId=null;$('auth-gate').hidden=false;document.querySelector('.composer-note').textContent='Inicia sesión para ver y enviar mensajes';document.querySelector('.composer-note').classList.remove('connected');paintProfile();render();return}
  if(authReady&&profile?.id===session.user.id)return;
  const {data,error}=await supabase.from('profiles').select('id,display_name,status,role,is_active,avatar_path').eq('id',session.user.id).maybeSingle();
  if(error){console.error('No se pudo validar el perfil, se conserva la sesión:',error);$('auth-gate').hidden=false;$('auth-error').textContent='No se pudo comprobar tu cuenta. Tu sesión sigue guardada; revisa la conexión y vuelve a cargar.';return}
  if(!data||!data.is_active){$('auth-gate').hidden=false;$('auth-error').textContent='Esta cuenta no está activa. Contacta con el administrador.';await supabase.auth.signOut();return}
  profile={...data,avatar_url:await signedAvatar(data.avatar_path)};paintProfile();$('auth-gate').hidden=true;
  document.querySelector('.composer-note').textContent='';document.querySelector('.composer-note').classList.remove('connected');
  await loadGroups();
  if(realtimeChannel)await supabase.removeChannel(realtimeChannel);
  realtimeChannel=supabase.channel('ghetto-messages').on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>{if(payload.new?.group_id===activeId)loadMessages(activeId)}).on('postgres_changes',{event:'*',schema:'public',table:'group_members'},()=>{loadGroups(activeId)}).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')toast('Se perdió la conexión en tiempo real. Reintentando…')});
  authReady=true;render()
}
function paintProfile(){
  const name=profile?.display_name||session?.user?.email?.split('@')[0]||'Invitado';
  $('profile-name').textContent=name;
  $('profile-status').textContent=profile?.status||(session?'Disponible':'Sin iniciar sesión');
  $('profile-role').textContent=profile?.role==='admin'?'Administrador':profile?'Miembro':'';
  $('profile-role').hidden=!profile;
  $('profile-avatar').innerHTML=`${avatarContent(initials(name),profile?.avatar_url)}<span class="presence"></span>`
}
function setProfilePhotoPreview(url=''){$('profile-avatar-preview').innerHTML=avatarContent(initials($('profile-display-name').value||profile?.display_name||'G'),url)}
function openProfileEditor(){$('profile-display-name').value=profile?.display_name||session?.user?.email?.split('@')[0]||'';$('profile-status-input').value=profile?.status||'';$('profile-avatar-input').value='';$('profile-save-error').textContent='';setProfilePhotoPreview(profile?.avatar_url);$('profile-dialog').showModal()}
async function compressAvatar(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Elige una imagen JPG, PNG o WebP.');
  if(file.size>10*1024*1024)throw new Error('La imagen original debe pesar menos de 10 MB.');
  const src=URL.createObjectURL(file),image=new Image();
  try{
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('No se pudo leer la imagen.'));image.src=src});
    const ratio=Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.82));
    if(!blob)blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.82));
    if(!blob)throw new Error('No se pudo preparar esta imagen. Prueba con otra.');
    return new File([blob],`avatar-${Date.now()}.${blob.type==='image/webp'?'webp':'jpg'}`,{type:blob.type})
  }finally{URL.revokeObjectURL(src)}
}
function previewChosenPhoto(){const file=$('profile-avatar-input').files?.[0];if(profilePreviewUrl){URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null}if(file){profilePreviewUrl=URL.createObjectURL(file);setProfilePhotoPreview(profilePreviewUrl)}else setProfilePhotoPreview(profile?.avatar_url)}
async function saveProfile(e){
  e.preventDefault();
  const display_name=$('profile-display-name').value.trim(),status=$('profile-status-input').value.trim();
  if(!display_name){$('profile-save-error').textContent='Escribe un nombre para guardar.';return}
  if(!supabase||!session){$('profile-save-error').textContent='Conecta tu cuenta para guardar cambios en tu perfil.';return}
  const button=$('profile-save'),file=$('profile-avatar-input').files?.[0],oldAvatarPath=profile?.avatar_path||null;button.disabled=true;$('profile-save-error').textContent='';let uploadedPath=null;
  try{
    let avatar_path=profile?.avatar_path||null;
    if(file){const image=await compressAvatar(file);if(image.size>5*1024*1024)throw new Error('La foto ocupa más de 5 MB incluso después de optimizarla.');uploadedPath=`${session.user.id}/${crypto.randomUUID()}.${image.type==='image/webp'?'webp':'jpg'}`;const {error:uploadError}=await supabase.storage.from('avatars').upload(uploadedPath,image,{contentType:image.type,cacheControl:'3600',upsert:false});if(uploadError)throw uploadError;avatar_path=uploadedPath}
    const {data,error}=await supabase.from('profiles').update({display_name,status,avatar_path}).eq('id',session.user.id).select('id,display_name,status,role,is_active,avatar_path').maybeSingle();
    if(error)throw error;
    if(!data){throw new Error('Supabase no devolvió tu perfil. Comprueba que tu cuenta esté activa y que la política de actualización de perfiles esté aplicada.')}
    avatarUrlCache.delete(avatar_path);profile={...data,avatar_url:await signedAvatar(data.avatar_path)};paintProfile();
    if(uploadedPath&&oldAvatarPath&&oldAvatarPath!==uploadedPath){const {error:removeError}=await supabase.storage.from('avatars').remove([oldAvatarPath]);if(removeError)console.warn('No se pudo retirar la foto anterior:',removeError)}
    await loadGroups(activeId);$('profile-dialog').close();toast('Perfil actualizado')
  }catch(error){if(uploadedPath)await supabase.storage.from('avatars').remove([uploadedPath]);$('profile-save-error').textContent=error.message||'No se pudo guardar el perfil. Comprueba los permisos de Supabase.';console.error('Error al guardar el perfil:',error)}
  finally{button.disabled=false}
}
function initials(name){return String(name||'G').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}
async function loadMessages(groupId=activeId){
  if(!supabase||!session||!groupId)return;
  const target=chats.find(c=>c.id===groupId);if(!target)return;
  const {data,error}=await supabase.from('messages').select('id,user_id,content,attachments,created_at,profiles(display_name,avatar_path)').eq('group_id',groupId).order('created_at',{ascending:false}).limit(150);
  if(error){toast('No se pudieron cargar los mensajes');console.error('Error al cargar mensajes:',error);return}
  target.messages=await Promise.all((data||[]).reverse().map(async m=>{const name=m.profiles?.display_name||'Miembro';const d=new Date(m.created_at);const mine=m.user_id===session.user.id;const attachments=await Promise.all((Array.isArray(m.attachments)?m.attachments:[]).map(async a=>({...a,url:await signedAttachment(a.path)})));return{who:mine?'Tú':name,initials:initials(mine?(profile?.display_name||name):name),avatarUrl:await signedAvatar(m.profiles?.avatar_path),kind:mine?'avatar-me':'avatar-group',text:m.content,attachments,time:d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}),mine}}));
  if(groupId===activeId)render()
}
async function loadGroups(preferredId=activeId){
  if(!supabase||!session)return;
  const {data:membershipRows,error:membershipError}=await supabase.from('group_members').select('group_id,role').eq('user_id',session.user.id);
  if(membershipError){toast('No se pudieron cargar tus grupos');console.error('Error al cargar membresías:',membershipError);return}
  const roleByGroup=new Map((membershipRows||[]).map(m=>[m.group_id,m.role]));
  let groupQuery=supabase.from('groups').select('id,name,description,avatar_path,created_by,created_at').order('created_at',{ascending:true});
  if(!isAppAdmin()){const ids=[...roleByGroup.keys()];if(!ids.length){chats=[];activeId=null;render();return}groupQuery=groupQuery.in('id',ids)}
  const {data:groupRows,error:groupsError}=await groupQuery;
  if(groupsError){toast('No se pudieron cargar los grupos');console.error('Error al cargar grupos:',groupsError);return}
  const loaded=await Promise.all((groupRows||[]).map(async g=>{
    const [memberResult,messageResult]=await Promise.all([
      supabase.from('group_members').select('user_id,role,profiles(display_name,avatar_path)').eq('group_id',g.id),
      supabase.from('messages').select('id,user_id,content,attachments,created_at,profiles(display_name,avatar_path)').eq('group_id',g.id).order('created_at',{ascending:false}).limit(150)
    ]);
    if(memberResult.error)console.error('Error al cargar miembros del grupo:',memberResult.error);
    if(messageResult.error)console.error('Error al cargar mensajes del grupo:',messageResult.error);
    const roster=await Promise.all((memberResult.data||[]).map(async m=>{const name=m.profiles?.display_name||'Miembro';const memberRole=m.role==='owner'?'propietario':m.role==='admin'?'admin del grupo':'miembro';return[initials(name),'avatar-group',name,m.user_id===session.user.id?'tú':memberRole,m.role,await signedAvatar(m.profiles?.avatar_path)]}));
    const messages=await Promise.all((messageResult.data||[]).reverse().map(async m=>{const name=m.profiles?.display_name||'Miembro';const mine=m.user_id===session.user.id;const d=new Date(m.created_at);const attachments=await Promise.all((Array.isArray(m.attachments)?m.attachments:[]).map(async a=>({...a,url:await signedAttachment(a.path)})));return{who:mine?'Tú':name,initials:initials(mine?(profile?.display_name||name):name),avatarUrl:await signedAvatar(m.profiles?.avatar_path),kind:mine?'avatar-me':'avatar-group',text:m.content,attachments,time:d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}),mine}}));
    const memberRole=roleByGroup.get(g.id)||(isAppAdmin()?'admin':null);
    return{id:g.id,name:g.name,sub:roster.length+' miembros',description:g.description||'',avatar:initials(g.name)||'GH',avatarPath:g.avatar_path||null,avatarUrl:await signedGroupAvatar(g.avatar_path),kind:'avatar-group',time:'',unread:0,group:true,createdBy:g.created_by,myRole:memberRole,people:roster,messages}
  }));
  chats=loaded;activeId=loaded.some(c=>c.id===preferredId)?preferredId:loaded[0]?.id||null;
  render()
}
function openGroupDialog(group=null){
  if(!supabase||!session){toast('Inicia sesión para crear un grupo');return}
  editingGroupId=group?.id||null;
  $('group-dialog-title').textContent=editingGroupId?'Editar grupo':'Crear grupo';
  $('group-save').textContent=editingGroupId?'Guardar cambios':'Crear grupo';
  $('group-name-input').value=group?.name||'';
  $('group-description-input').value=group?.description||'';
  $('group-avatar-input').value='';setGroupPhotoPreview(group?.avatarUrl||'',group?.name||'GH');
  $('group-save-error').textContent='';
  $('group-dialog').showModal()
}
function setGroupPhotoPreview(url='',name='GH'){$('group-avatar-preview').innerHTML=avatarContent(initials(name)||'GH',url)}
function previewGroupPhoto(){const file=$('group-avatar-input').files?.[0];if(groupPhotoPreviewUrl){URL.revokeObjectURL(groupPhotoPreviewUrl);groupPhotoPreviewUrl=null}if(file){groupPhotoPreviewUrl=URL.createObjectURL(file);setGroupPhotoPreview(groupPhotoPreviewUrl,$('group-name-input').value||'GH')}else setGroupPhotoPreview(active()?.avatarUrl||'',$('group-name-input').value||'GH')}
async function saveGroup(e){
  e.preventDefault();
  const name=$('group-name-input').value.trim(),description=$('group-description-input').value.trim();
  if(name.length<2){$('group-save-error').textContent='El nombre debe tener al menos 2 caracteres.';return}
  if(!supabase||!session)return;
  const button=$('group-save'),file=$('group-avatar-input').files?.[0],isEditing=Boolean(editingGroupId),id=editingGroupId||crypto.randomUUID(),oldPath=chats.find(c=>c.id===id)?.avatarPath||null;let uploadedPath=null,createdGroup=false;button.disabled=true;$('group-save-error').textContent='';
  try{
    if(!isEditing){const {error:createError}=await supabase.from('groups').insert({id,name,description,created_by:session.user.id});if(createError)throw createError;createdGroup=true}
    let avatar_path=oldPath;
    if(file){const image=await compressAvatar(file);if(image.size>5*1024*1024)throw new Error('La imagen ocupa más de 5 MB después de optimizarla.');uploadedPath=`${id}/${crypto.randomUUID()}.${image.type==='image/webp'?'webp':'jpg'}`;const {error:uploadError}=await supabase.storage.from('group-avatars').upload(uploadedPath,image,{contentType:image.type,cacheControl:'3600',upsert:false});if(uploadError)throw uploadError;avatar_path=uploadedPath}
    const update={name,description,updated_at:new Date().toISOString()};if(file)update.avatar_path=avatar_path;
    const {data,error}=await supabase.from('groups').update(update).eq('id',id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('No tienes permisos para editar este grupo.');
    if(!isEditing){const {error:memberError}=await supabase.from('group_members').insert({group_id:id,user_id:session.user.id,role:'owner'});if(memberError)throw memberError}
    if(uploadedPath&&oldPath){const {error:removeError}=await supabase.storage.from('group-avatars').remove([oldPath]);if(removeError)console.warn('No se pudo retirar la imagen anterior del grupo:',removeError)}
    groupAvatarUrlCache.delete(oldPath);await loadGroups(id);if(!isEditing)app.classList.add('chat-open');toast(isEditing?'Grupo actualizado':'Grupo creado');$('group-dialog').close()
  }catch(error){if(uploadedPath)await supabase.storage.from('group-avatars').remove([uploadedPath]);if(createdGroup)await supabase.from('groups').delete().eq('id',id);$('group-save-error').textContent=error.message||'No se pudo guardar el grupo. Comprueba los permisos e inténtalo otra vez.';console.error('Error al guardar grupo:',error)}
  finally{button.disabled=false}
}
async function openMembersDialog(){
  const c=active();if(!canManageGroup(c)){toast('Solo los administradores pueden gestionar miembros');return}
  $('members-dialog-title').textContent='Miembros · '+c.name;
  $('members-dialog').querySelector('.members-hint').textContent=isAppAdmin()
    ?'Añade personas al grupo o pulsa «Quitar» para retirarlas. Su cuenta y los mensajes anteriores no se borran.'
    :'Activa o desactiva personas para añadirlas o quitarlas de este grupo.';
  $('members-save-error').textContent='';$('members-dialog').showModal();
  await refreshMembersList(c.id)
}
async function refreshMembersList(groupId){
  const list=$('members-list');list.innerHTML='<div class="empty">Cargando miembros…</div>';
  const [profileResult,membershipResult]=await Promise.all([
    supabase.from('profiles').select('id,display_name,role,avatar_path').eq('is_active',true).order('display_name'),
    supabase.from('group_members').select('user_id,role').eq('group_id',groupId)
  ]);
  if(profileResult.error||membershipResult.error){$('members-save-error').textContent='No se pudo cargar la lista de miembros.';list.innerHTML='';return}
  const memberMap=new Map((membershipResult.data||[]).map(m=>[m.user_id,m.role]));
  list.innerHTML=(await Promise.all((profileResult.data||[]).map(async p=>{
    const groupRole=memberMap.get(p.id),isOwner=groupRole==='owner',checked=Boolean(groupRole);
    const control=checked&&isAppAdmin()
      ?`<button type="button" class="member-remove-button" data-member-remove data-user-id="${esc(p.id)}" aria-label="Quitar a ${esc(p.display_name)} del grupo">Quitar</button>`
      :isOwner?'<span class="member-owner">Propietario</span>':checked
      ?`<select class="member-role-select" data-member-role data-user-id="${esc(p.id)}" aria-label="Rol de ${esc(p.display_name)}"><option value="member" ${groupRole==='member'?'selected':''}>Miembro</option><option value="admin" ${groupRole==='admin'?'selected':''}>Admin del grupo</option></select><input type="checkbox" data-member-toggle data-user-id="${esc(p.id)}" checked aria-label="Quitar a ${esc(p.display_name)}">`
      :`<span></span><input type="checkbox" data-member-toggle data-user-id="${esc(p.id)}" aria-label="Añadir a ${esc(p.display_name)}">`;
    return`<div class="member-option"><div class="avatar avatar-group">${avatarContent(initials(p.display_name),await signedAvatar(p.avatar_path))}</div><div class="member-option-copy"><strong>${esc(p.display_name)}</strong><small>${p.role==='admin'?'Admin de Ghetto':groupRole==='admin'?'Admin del grupo':groupRole==='owner'?'Propietario':checked?'Miembro':'Sin acceso al grupo'}</small></div><div class="member-option-controls">${control}</div></div>`
  }))).join('')||'<div class="empty">No hay cuentas activas.</div>';
  list.querySelectorAll('[data-member-toggle]').forEach(input=>input.addEventListener('change',async()=>{
    input.disabled=true;$('members-save-error').textContent='';
    const userId=input.dataset.userId;
    const result=input.checked
      ?await supabase.from('group_members').upsert({group_id:groupId,user_id:userId,role:'member'},{onConflict:'group_id,user_id'})
      :await supabase.from('group_members').delete().eq('group_id',groupId).eq('user_id',userId);
    if(result.error){input.checked=!input.checked;$('members-save-error').textContent='No se pudo actualizar el miembro. Comprueba los permisos.';console.error('Error al actualizar miembro:',result.error)}
    else{await loadGroups(activeId);await refreshMembersList(groupId)}
    input.disabled=false
  }));
  list.querySelectorAll('[data-member-remove]').forEach(button=>button.addEventListener('click',async()=>{
    if(!isAppAdmin())return;
    if(!window.confirm('¿Quitar a esta persona de este grupo? Su cuenta y sus mensajes anteriores no se eliminarán.'))return;
    button.disabled=true;$('members-save-error').textContent='';
    const {error}=await supabase.from('group_members').delete().eq('group_id',groupId).eq('user_id',button.dataset.userId);
    if(error){$('members-save-error').textContent='No se pudo quitar a esta persona del grupo.';console.error('Error al quitar miembro:',error);button.disabled=false}
    else{await loadGroups(activeId);await refreshMembersList(groupId);toast('Persona eliminada del grupo')}
  }));
  list.querySelectorAll('[data-member-role]').forEach(select=>select.addEventListener('change',async()=>{
    select.disabled=true;
    const {error}=await supabase.from('group_members').update({role:select.value}).eq('group_id',groupId).eq('user_id',select.dataset.userId);
    if(error){$('members-save-error').textContent='No se pudo cambiar el rol de este miembro.';console.error('Error al cambiar rol:',error)}
    else{await loadGroups(activeId);await refreshMembersList(groupId)}
    select.disabled=false
  }))
}
async function initializeBackend(){
  try{
    const response=await fetch('/.netlify/functions/config',{cache:'no-store'});const config=await response.json();
    if(!config.configured){showSetupGate('Ghetto se está preparando','La base de datos aún no está conectada. Vuelve a intentarlo más tarde.');document.querySelector('.composer-note').textContent='La conversación se activará al conectar la base de datos';return}
    supabase=createClient(config.url,config.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window.localStorage}});$('auth-gate').hidden=false;$('auth-form').hidden=false;$('auth-mode').hidden=false;
    setAuthMode(authRecoveryMode?'reset':inviteFromUrl?'register':'login');
    if(inviteFromUrl){$('invite-code').value=inviteFromUrl;history.replaceState({},'',location.pathname)}
    $('auth-mode').addEventListener('click',()=>setAuthMode(authMode==='login'?'register':'login'));
    $('auth-forgot').addEventListener('click',async()=>{
      const email=$('auth-email').value.trim();if(!email){$('auth-error').textContent='Escribe primero el correo de tu cuenta.';$('auth-email').focus();return}
      const button=$('auth-forgot');button.disabled=true;$('auth-error').textContent='';
      try{const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/?reset=1'});if(error)throw error;$('auth-error').textContent='Si la cuenta existe, enviaremos un enlace para cambiar la contraseña.'}
      catch(error){$('auth-error').textContent='No se pudo solicitar el enlace. Comprueba el correo e inténtalo otra vez.';console.error('Error al solicitar recuperación:',error)}
      finally{button.disabled=false}
    });
    $('auth-form').addEventListener('submit',async e=>{
      e.preventDefault();const button=$('auth-submit');button.disabled=true;$('auth-error').textContent='';
      const email=$('auth-email').value.trim();const password=$('auth-password').value;
      try{
        if(authMode==='reset'){const {error}=await supabase.auth.updateUser({password});if(error)throw error;authRecoveryMode=false;const {data:sessionData,error:sessionError}=await supabase.auth.getSession();if(sessionError)throw sessionError;if(sessionData.session)await handleAuthSession(sessionData.session);else setAuthMode('login');toast('Contraseña actualizada');return}
        if(authMode==='register'){const r=await fetch('/.netlify/functions/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,displayName:$('display-name').value,inviteCode:$('invite-code').value})});const result=await r.json();if(!r.ok)throw new Error(result.error||'No se pudo crear la cuenta.')}
        const {data,error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;await handleAuthSession(data.session)
      }catch(error){$('auth-error').textContent=authMode==='reset'?'No se pudo cambiar la contraseña. Abre de nuevo el enlace de recuperación y vuelve a intentarlo.':error.message||'No se pudo iniciar sesión'}
      finally{button.disabled=false}
    });
    supabase.auth.onAuthStateChange((event,next)=>{if(event==='PASSWORD_RECOVERY'){showPasswordRecovery();return}setTimeout(()=>{if(!authRecoveryMode)handleAuthSession(next)},0)});
    const {data,error}=await supabase.auth.getSession();if(error)throw error;
    if(authRecoveryMode){history.replaceState({},'',location.pathname);showPasswordRecovery()}else await handleAuthSession(data.session)
  }catch(error){console.error('No se pudo conectar con Supabase:',error);showSetupGate('Sin conexión con Ghetto','No se pudo conectar con la base de datos. Comprueba internet y vuelve a cargar la app.');document.querySelector('.composer-note').textContent='No hay conexión con la base de datos'}
}
async function createInvite(){
  if(!supabase||!session){toast('Las invitaciones estarán disponibles al conectar Supabase');return}
  const button=document.querySelector('[data-invite]');if(button)button.disabled=true;
  try{
    const {data:currentProfile,error:profileError}=await supabase.from('profiles').select('role,is_active').eq('id',session.user.id).maybeSingle();
    if(profileError)throw new Error('No se pudo comprobar tu rol. Revisa la conexión e inténtalo de nuevo.');
    if(String(currentProfile?.role||'').toLowerCase()!=='admin'||currentProfile?.is_active!==true)throw new Error('Tu cuenta no tiene permisos de administrador para invitar.');
    profile={...profile,...currentProfile};render();
    const {data,error:sessionError}=await supabase.auth.getSession();if(sessionError)throw sessionError;
    const response=await fetch('/.netlify/functions/create-invite',{method:'POST',headers:{authorization:`Bearer ${data.session.access_token}`}});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'No se pudo crear la invitación');
    $('invite-url').value=result.url;$('invite-feedback').textContent='';$('invite-dialog').showModal();
  }catch(error){toast(error.message||'No se pudo crear la invitación')}
  finally{if(button)button.disabled=false}
}
async function copyInviteLink(){const url=$('invite-url').value;if(!url)return;try{await navigator.clipboard.writeText(url);$('invite-feedback').textContent='Enlace copiado. Ya puedes pegarlo en WhatsApp.'}catch{const field=$('invite-url');field.focus();field.select();$('invite-feedback').textContent='Selecciona y copia el enlace para compartirlo.'}}
async function shareInviteLink(){const url=$('invite-url').value;if(!url)return;if(navigator.share){try{await navigator.share({title:'Invitación a Ghetto',text:'Únete a nuestro grupo en Ghetto',url});$('invite-dialog').close()}catch(error){if(error.name!=='AbortError')$('invite-feedback').textContent='No se pudo abrir el menú de compartir. Puedes copiar el enlace.'}}else await copyInviteLink()}
const allowedAttachmentTypes=new Set(['image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain','application/zip','application/x-zip-compressed','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','video/mp4','video/webm','audio/mpeg','audio/ogg','audio/wav','audio/webm']);
function chooseAttachments(){if(!session){toast('Inicia sesión para adjuntar archivos');return}if(!activeId){toast('Abre un grupo antes de adjuntar archivos');return}$('attachment-input').click()}
function addAttachments(fileList){for(const file of fileList){if(!allowedAttachmentTypes.has(file.type)){toast(`No se admite el formato de ${file.name}. Prueba con una imagen, PDF, documento, audio o vídeo.`);continue}if(file.size>10*1024*1024){toast(`${file.name} supera el límite de 10 MB.`);continue}if(pendingFiles.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))continue;if(pendingFiles.length>=5){toast('Puedes adjuntar hasta 5 archivos por mensaje.');break}if(pendingFiles.reduce((sum,f)=>sum+f.size,0)+file.size>20*1024*1024){toast('El total de archivos por mensaje no puede superar 20 MB.');break}pendingFiles.push(file)}renderPendingAttachments()}
function renderPendingAttachments(){const tray=$('attachment-preview');tray.hidden=!pendingFiles.length;tray.innerHTML=pendingFiles.map((file,index)=>`<div class="pending-attachment"><span class="pending-file-icon">${file.type.startsWith('image/')?'▧':file.type.startsWith('video/')?'▶':'↧'}</span><span class="pending-file-copy"><strong>${esc(file.name)}</strong><small>${formatFileSize(file.size)}</small></span><button type="button" data-remove-file="${index}" aria-label="Quitar ${esc(file.name)}">×</button></div>`).join('');tray.querySelectorAll('[data-remove-file]').forEach(button=>button.addEventListener('click',()=>{pendingFiles.splice(Number(button.dataset.removeFile),1);renderPendingAttachments()}))}
async function sendMessage(e){
  e.preventDefault();const input=$('message-input'),text=input.value.trim();if(!text&&!pendingFiles.length)return;
  if(!supabase||!session){toast('Inicia sesión para enviar mensajes');return}if(!activeId){toast('Abre un grupo antes de enviar mensajes');return}
  const groupId=activeId,files=[...pendingFiles],button=document.querySelector('.send-button'),uploadedPaths=[];button.disabled=true;
  try{
    const attachments=[];
    for(const file of files){const safeName=file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-100)||'archivo';const path=`${session.user.id}/${crypto.randomUUID()}_${safeName}`;const {error}=await supabase.storage.from('attachments').upload(path,file,{contentType:file.type,cacheControl:'3600',upsert:false});if(error)throw new Error(`No se pudo subir ${file.name}: ${error.message}`);uploadedPaths.push(path);attachments.push({path,name:file.name,type:file.type,size:file.size})}
    const {error}=await supabase.from('messages').insert({group_id:groupId,user_id:session.user.id,content:text||'Se compartió un archivo',attachments});if(error)throw error;
    input.value='';pendingFiles=[];$('attachment-input').value='';renderPendingAttachments();await loadMessages(groupId)
  }catch(error){if(uploadedPaths.length)await supabase.storage.from('attachments').remove(uploadedPaths);toast(error.message||'No se pudo enviar el mensaje o los archivos');console.error('Error al adjuntar en Ghetto:',error)}
  finally{button.disabled=false}
}

function openImageLightbox(src,alt='Imagen'){
  if(!src)return;
  $('image-lightbox-image').src=src;
  $('image-lightbox-image').alt=alt||'Imagen ampliada';
  $('image-lightbox-caption').textContent=alt||'';
  $('image-lightbox').showModal()
}
$('image-lightbox-close').addEventListener('click',()=>$('image-lightbox').close());
$('image-lightbox').addEventListener('click',e=>{if(e.target===$('image-lightbox'))$('image-lightbox').close()});
document.addEventListener('click',e=>{
  const image=e.target.closest('.avatar img');
  if(!image)return;
  e.preventDefault();e.stopPropagation();
  openImageLightbox(image.currentSrc||image.src,image.alt||'')
},true);

$('composer').addEventListener('submit',sendMessage);$('attachment-input').addEventListener('change',e=>{addAttachments(e.target.files);e.target.value=''});document.querySelector('.attach-button').addEventListener('click',chooseAttachments);$('search').addEventListener('input',renderList);$('new-chat').addEventListener('click',()=>openGroupDialog());
$('invite-copy').addEventListener('click',copyInviteLink);$('invite-share').addEventListener('click',shareInviteLink);$('invite-close').addEventListener('click',()=>$('invite-dialog').close());$('invite-done').addEventListener('click',()=>$('invite-dialog').close());
$('filter-button').addEventListener('click',()=>toast('Mostrando todos tus grupos'));$('profile-edit').addEventListener('click',openProfileEditor);$('profile-form').addEventListener('submit',saveProfile);$('profile-avatar-input').addEventListener('change',previewChosenPhoto);$('profile-display-name').addEventListener('input',()=>{if(!$('profile-avatar-input').files?.length)setProfilePhotoPreview(profile?.avatar_url)});$('profile-dialog').addEventListener('close',()=>{if(profilePreviewUrl){URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null}});$('profile-close').addEventListener('click',()=>$('profile-dialog').close());$('profile-cancel').addEventListener('click',()=>$('profile-dialog').close());$('group-form').addEventListener('submit',saveGroup);$('group-avatar-input').addEventListener('change',previewGroupPhoto);$('group-name-input').addEventListener('input',()=>{if(!$('group-avatar-input').files?.length)setGroupPhotoPreview(active()?.avatarUrl||'',$('group-name-input').value||'GH')});$('group-dialog').addEventListener('close',()=>{if(groupPhotoPreviewUrl){URL.revokeObjectURL(groupPhotoPreviewUrl);groupPhotoPreviewUrl=null}});$('group-close').addEventListener('click',()=>$('group-dialog').close());$('group-cancel').addEventListener('click',()=>$('group-dialog').close());$('members-close').addEventListener('click',()=>$('members-dialog').close());$('profile-logout').addEventListener('click',async()=>{if(supabase&&session){await supabase.auth.signOut();return}toast('Inicia sesión para cerrar tu cuenta')});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));render();initializeBackend();
