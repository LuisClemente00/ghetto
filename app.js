import { createClient } from '@supabase/supabase-js';

let chats=[];let activeId=null;let stories=[],storyViewerItems=[],storyViewerIndex=0;const storyMediaUrlCache=new Map();let voiceRecorder=null,voiceChunks=[],voiceBlob=null,voicePreviewUrl=null,voiceTimer=null,voiceStartedAt=0;let editingGroupId=null;let pendingFiles=[];let toastTimer;let supabase=null;let session=null;let profile=null;let realtimeChannel=null;let notificationChannel=null;let typingChannel=null;let typingTimer=null;let typingActive=false;let notifications=[];let currentReply=null;let vapidPublicKey=null;let adminData=null;let authMode='login';let authReady=false;let profilePreviewUrl=null;let groupPhotoPreviewUrl=null;const avatarUrlCache=new Map(),groupAvatarUrlCache=new Map(),attachmentUrlCache=new Map();const inviteFromUrl=new URLSearchParams(location.search).get('invite');const requestedGroupFromUrl=new URLSearchParams(location.search).get('group');const REACTION_EMOJIS=['❤️','👍','😂','😮','😢','🔥'];let authRecoveryMode=new URLSearchParams(location.search).get('reset')==='1'||new URLSearchParams(location.hash.slice(1)).get('type')==='recovery';
const $=id=>document.getElementById(id);const app=document.querySelector('.app-shell');
function active(){return chats.find(c=>c.id===activeId)||chats[0]||{id:null,name:'Tus grupos',sub:'Crea un grupo o pide acceso',avatar:'GH',kind:'avatar-group',people:[],messages:[],description:'',myRole:null}}
function unreadMessageTotal(){return chats.reduce((total,chat)=>total+Math.max(0,Number(chat.unread)||0),0)}
function updateAppBadge(){
 const total=session?unreadMessageTotal():0;
 try{
  if(total>0&&typeof navigator.setAppBadge==='function')navigator.setAppBadge(total).catch(()=>{});
  else if(typeof navigator.clearAppBadge==='function')navigator.clearAppBadge().catch(()=>{});
 }catch(error){console.debug('El navegador no permite actualizar el distintivo:',error)}
 return total;
}
function syncPushNotifications(){
 if(!('serviceWorker'in navigator))return;
 const unreadGroupIds=chats.filter(chat=>Number(chat.unread)>0).map(chat=>chat.id);
 navigator.serviceWorker.ready.then(registration=>registration.active?.postMessage({type:'SYNC_UNREAD_GROUPS',groupIds:unreadGroupIds})).catch(()=>{});
}
function isAppAdmin(){return String(profile?.role||'').toLowerCase()==='admin'&&profile?.is_active===true}
function renderList(){
  const term=$('search').value.toLowerCase();
  $('chat-list').innerHTML=chats.filter(c=>`${c.name} ${c.sub}`.toLowerCase().includes(term)).map(c=>{
    const last=c.messages[c.messages.length-1];
    const preview=last?.attachments?.some(a=>a.type?.startsWith('audio/'))?'🎙️ Nota de voz':last?.attachments?.length?`📎 ${last.attachments[0].name}${last.attachments.length>1?` y ${last.attachments.length-1} más`:''}`:last?.text||c.description||'Empieza la conversación';
    return `<div class="chat-item ${c.id===activeId?'active':''}" data-id="${esc(c.id)}"><div class="avatar ${esc(c.kind)}">${avatarContent(c.avatar,c.avatarUrl)}</div><div class="chat-copy"><div class="chat-top"><strong>${esc(c.name)}</strong><span class="chat-time">${esc(last?.time||c.time||'')}</span></div><div class="chat-bottom"><span class="chat-preview">${last?.mine?'Tú: ':''}${esc(preview)}</span>${c.unread?`<span class="unread">${c.unread}</span>`:''}</div></div></div>`
  }).join('')||`<div class="empty">${session?'Aún no tienes grupos. Pulsa + para crear uno.':'Inicia sesión para ver tus grupos.'}</div>`;
  document.querySelectorAll('.chat-item').forEach(el=>el.addEventListener('click',()=>selectChat(el.dataset.id)))
}
function renderHeader(){const c=active();$('conversation-header').innerHTML=`<button class="icon-button mobile-back" id="back" aria-label="Volver a chats"><svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></button><div class="avatar ${esc(c.kind)}">${avatarContent(c.avatar,c.avatarUrl)}</div><div class="head-copy"><strong>${esc(c.name)}</strong><span>${esc(c.sub)}</span></div><div class="head-actions"><button class="icon-button" id="info-button" aria-label="Información del chat" title="Información">···</button></div>`;$('back')?.addEventListener('click',()=>app.classList.remove('chat-open'));$('info-button')?.addEventListener('click',()=>{if(window.matchMedia('(max-width: 1080px)').matches)$('details').classList.add('mobile-open');else $('details').scrollIntoView({behavior:'smooth'})})}
function canManageGroup(c=active()){return Boolean(isAppAdmin()||c?.myRole==='owner'||c?.myRole==='admin')}
function renderDetails(){
 const c=active(),people=c.people||[],settings=c.settings||{};
 const members=people.map(p=>'<div class="member"><div class="avatar '+esc(p[1])+'">'+avatarContent(p[0],p[5])+'</div><div><strong>'+esc(p[2])+'</strong><small>'+esc(p[3])+'</small></div></div>').join('');
 const actions='<button class="detail-action" data-search-messages><span>⌕</span>Buscar mensajes</button><button class="detail-action" data-group-prefs><span>⚙</span>Avisos '+(settings.is_muted?'silenciados':'del grupo')+'</button>'+(isAppAdmin()?'<button class="detail-action" data-invite><span>＋</span>Invitar</button>':'')+(canManageGroup(c)?'<button class="detail-action" data-edit-group><span>✎</span>Editar</button><button class="detail-action" data-members><span>♙</span>Miembros</button>':'');
 $('details').innerHTML='<div class="details-top"><strong>Información del grupo</strong><button class="icon-button" aria-label="Cerrar">×</button></div><div class="group-profile"><div class="avatar '+esc(c.kind)+'">'+avatarContent(c.avatar,c.avatarUrl)+'</div><h2>'+esc(c.name)+'</h2><p>'+esc(c.description||c.sub)+'</p></div><div class="detail-actions">'+actions+'</div><section class="detail-section"><h3>Miembros · '+people.length+'</h3>'+(members||'<div class="member"><strong>Aún no hay miembros</strong></div>')+'</section>';
 $('details').querySelector('[data-invite]')?.addEventListener('click',()=>createInvite());
 $('details').querySelector('[data-edit-group]')?.addEventListener('click',()=>openGroupDialog(c));
 $('details').querySelector('[data-members]')?.addEventListener('click',openMembersDialog);
 $('details').querySelector('[data-search-messages]')?.addEventListener('click',openMessageSearch);
 $('details').querySelector('[data-group-prefs]')?.addEventListener('click',openGroupPreferences);
 $('details').querySelector('.details-top .icon-button')?.addEventListener('click',()=>$('details').classList.remove('mobile-open'))
}
function renderMessages(){
 const c=active(),area=$('messages'),banner=$('pinned-banner');
 if(!c.id){area.innerHTML='<div class="empty">Crea un grupo para empezar a conversar.</div>';banner.hidden=true;return}
 if(c.pinnedMessage){banner.hidden=false;banner.innerHTML='<span>📌</span><div><strong>Mensaje fijado</strong><div>'+esc(c.pinnedMessage.content||'Mensaje')+'</div></div>'+(canManageGroup(c)?'<button type="button" data-unpin>Quitar</button>':'');banner.querySelector('[data-unpin]')?.addEventListener('click',()=>pinMessage(null))}
 else{banner.hidden=true;banner.innerHTML=''}
 const unreadIndex=c.readAt?c.messages.findIndex(m=>!m.mine&&m.createdAt&&new Date(m.createdAt)>new Date(c.readAt)):-1;
 area.innerHTML=c.messages.map((m,index)=>{
  const quote=m.replyPreview?'<div class="message-reply-quote"><strong>'+esc(m.replyPreview.who)+'</strong>'+esc(m.replyPreview.content)+'</div>':'';
  const reactions=(m.reactions||[]).filter(r=>r.count>0).map(r=>'<button type="button" class="reaction-chip '+(r.mine?'active':'')+'" data-react data-message-id="'+esc(m.id)+'" data-emoji="'+esc(r.emoji)+'">'+esc(r.emoji)+' '+r.count+'</button>').join('');
  const reactionPicker='<details class="reaction-picker"><summary aria-label="Añadir reacción" title="Añadir reacción">☺</summary><div class="reaction-picker-menu">'+REACTION_EMOJIS.map(emoji=>'<button type="button" data-react data-message-id="'+esc(m.id)+'" data-emoji="'+emoji+'" aria-label="Reaccionar con '+emoji+'">'+emoji+'</button>').join('')+'</div></details>';
  const divider=unreadIndex===index?'<div class="unread-divider">Mensajes nuevos</div>':'';
  return divider+'<div class="message-row '+(m.mine?'mine':'')+'" id="message-'+esc(m.id)+'" data-message-id="'+esc(m.id)+'">'+(m.mine?'':'<div class="avatar '+esc(m.kind)+'">'+avatarContent(m.initials,m.avatarUrl)+'</div>')+'<div class="bubble-wrap">'+(m.mine?'':'<div class="sender">'+esc(m.who)+'</div>')+quote+(m.text&&m.text!=='Se compartió un archivo'&&m.text!=='🎙️ Nota de voz'?'<div class="bubble">'+esc(m.text).replaceAll('\n','<br>')+(m.editedAt?'<small class="edited-label"> editado</small>':'')+'</div>':'')+(m.attachments||[]).map(renderAttachment).join('')+'<div class="bubble-meta">'+esc(m.time)+(m.mine?'　✓✓':'')+'</div><div class="message-tools"><button type="button" data-reply data-message-id="'+esc(m.id)+'">↩ Responder</button>'+(canManageGroup(c)?'<button type="button" class="message-pin" data-pin data-message-id="'+esc(m.id)+'">'+(c.pinnedMessageId===m.id?'Desfijar':'Fijar')+'</button>':'')+reactionPicker+'</div><div class="message-reactions">'+reactions+'</div></div>'+(m.mine?'<div class="avatar avatar-me">'+avatarContent(m.initials,profile?.avatar_url)+'</div>':'')+'</div>'
 }).join('')||'<div class="empty">Aún no hay mensajes. ¡Rompe el hielo!</div>';
 $('message-area').scrollTop=$('message-area').scrollHeight;
 area.querySelectorAll('[data-reply]').forEach(b=>b.addEventListener('click',()=>startReply(b.dataset.messageId)));
 area.querySelectorAll('[data-react]').forEach(b=>b.addEventListener('click',()=>{b.closest('.reaction-picker')?.removeAttribute('open');toggleReaction(b.dataset.messageId,b.dataset.emoji)}));
 area.querySelectorAll('[data-pin]').forEach(b=>b.addEventListener('click',()=>pinMessage(b.dataset.messageId)))
}

async function signedStoryMedia(path){
 if(!path||!supabase)return'';
 const cached=storyMediaUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;
 const {data,error}=await supabase.storage.from('story-media').createSignedUrl(path,300);
 if(error){console.warn('No se pudo abrir un estado:',error);return''}
 storyMediaUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+270000});return data.signedUrl
}
async function loadStories(){
 if(!supabase||!session){stories=[];renderStoriesRail();return}
 const {data,error}=await supabase.from('stories').select('id,user_id,text_content,media_path,media_type,audience_group_ids,created_at,expires_at,profiles!stories_user_id_fkey(display_name,avatar_path)').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:true}).limit(250);
 if(error){console.warn('No se pudieron cargar los estados:',error);return}
 const rows=data||[],ids=rows.map(s=>s.id);
 const {data:viewRows}=ids.length?await supabase.from('story_views').select('story_id,viewer_id').in('story_id',ids).eq('viewer_id',session.user.id):{data:[]};
 const viewed=new Set((viewRows||[]).map(v=>v.story_id));
 stories=await Promise.all(rows.map(async s=>({...s,author:s.profiles?.display_name||'Miembro',avatarUrl:await signedAvatar(s.profiles?.avatar_path),mediaUrl:s.media_path?await signedStoryMedia(s.media_path):'',viewed:viewed.has(s.id),mine:s.user_id===session.user.id})));
 renderStoriesRail()
}
function renderStoriesRail(){
 const rail=$('stories-rail');if(!rail)return;
 if(!session){rail.innerHTML='';rail.hidden=true;return}
 rail.hidden=false;
 const authors=new Map();stories.forEach(s=>{if(!authors.has(s.user_id))authors.set(s.user_id,[]);authors.get(s.user_id).push(s)});
 const own=authors.get(session.user.id)||[];
 const other=[...authors.entries()].filter(([id])=>id!==session.user.id).map(([id,list])=>({id,list,last:list[list.length-1],unseen:list.some(s=>!s.viewed)})).sort((a,b)=>new Date(b.last.created_at)-new Date(a.last.created_at));
 rail.innerHTML='<button class="story-person story-own" type="button" id="story-create"><span class="story-avatar-wrap">'+(profile?.avatar_url?'<img src="'+esc(profile.avatar_url)+'" alt="">':'<span>'+esc(initials(profile?.display_name||'Tú'))+'</span>')+'<i>+</i></span><strong>Mi estado</strong><small>'+(own.length?'Ver mi estado':'Añadir estado')+'</small></button>'+other.map(person=>'<button class="story-person" type="button" data-story-user="'+esc(person.id)+'"><span class="story-avatar-wrap '+(person.unseen?'unseen':'seen')+'">'+(person.last.avatarUrl?'<img src="'+esc(person.last.avatarUrl)+'" alt="">':'<span>'+esc(initials(person.last.author))+'</span>')+'</span><strong>'+esc(person.last.author)+'</strong><small>'+(person.unseen?'Nuevo estado':'Visto')+'</small></button>').join('');
 $('story-create').addEventListener('click',()=>{if(own.length)openStoryViewer(session.user.id);else openStoryCreate()});
 $('story-create').querySelector('.story-avatar-wrap i').addEventListener('click',event=>{event.stopPropagation();openStoryCreate()});
 rail.querySelectorAll('[data-story-user]').forEach(button=>button.addEventListener('click',()=>openStoryViewer(button.dataset.storyUser)))
}
function openStoryCreate(){
 if(!chats.length){toast('Necesitas pertenecer al menos a un grupo para publicar un estado.');return}
 $('story-text').value='';$('story-media').value='';$('story-media-name').textContent='Opcional · Foto o vídeo (máx. 50 MB)';
 $('story-audience').innerHTML=chats.map(c=>'<label class="story-audience-option"><input type="checkbox" value="'+esc(c.id)+'" checked><span>'+esc(c.name)+'</span></label>').join('');
 $('story-error').textContent='';$('story-submit').disabled=false;$('story-create-dialog').showModal()
}
async function publishStory(event){
 event.preventDefault();if(!supabase||!session)return;
 const text=$('story-text').value.trim(),file=$('story-media').files?.[0],audience=[...$('story-audience').querySelectorAll('input:checked')].map(input=>input.value);
 if(!text&&!file){$('story-error').textContent='Escribe algo o selecciona una foto o un vídeo.';return}
 if(!audience.length){$('story-error').textContent='Selecciona al menos un grupo.';return}
 if(text.length>500){$('story-error').textContent='El texto no puede superar los 500 caracteres.';return}
 if(file&&(!['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'].includes(file.type)||file.size>50*1024*1024)){$('story-error').textContent='Formato no compatible o archivo superior a 50 MB.';return}
 const button=$('story-submit');button.disabled=true;$('story-error').textContent='';
 const id=crypto.randomUUID();let path=null;
 try{
  if(file){const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm'})[file.type];path=session.user.id+'/'+id+'.'+ext}
  const {error:insertError}=await supabase.from('stories').insert({id,user_id:session.user.id,text_content:text,media_path:path,media_type:file?.type||null,audience_group_ids:audience});
  if(insertError)throw insertError;
  if(file){const {error:uploadError}=await supabase.storage.from('story-media').upload(path,file,{contentType:file.type,upsert:false});if(uploadError){await supabase.from('stories').delete().eq('id',id);throw uploadError}}
  $('story-create-dialog').close();await loadStories();toast('Estado publicado. Estará disponible durante 24 horas.')
 }catch(error){console.error('No se pudo publicar el estado:',error);if(path)await supabase.storage.from('story-media').remove([path]);await supabase.from('stories').delete().eq('id',id);$('story-error').textContent=error.message||'No se pudo publicar el estado.'}
 finally{button.disabled=false}
}
async function openStoryViewer(userId){
 storyViewerItems=stories.filter(s=>s.user_id===userId);storyViewerIndex=0;if(!storyViewerItems.length)return;
 $('story-viewer-dialog').showModal();await showStoryAt(0)
}
async function showStoryAt(index){
 if(index<0||index>=storyViewerItems.length){$('story-viewer-dialog').close();return}
 storyViewerIndex=index;const story=storyViewerItems[index];
 $('story-viewer-author').textContent=story.mine?'Tu estado':story.author;
 $('story-viewer-time').textContent=new Date(story.created_at).toLocaleString('es-ES',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
 $('story-viewer-content').innerHTML=(story.mediaUrl?(story.media_type.startsWith('video/')?'<video src="'+esc(story.mediaUrl)+'" controls autoplay playsinline></video>':'<img src="'+esc(story.mediaUrl)+'" alt="Estado de '+esc(story.author)+'">'):'')+(story.text_content?'<p>'+esc(story.text_content).replace(/\n/g,'<br>')+'</p>':'');
 $('story-viewer-delete').hidden=!story.mine;$('story-viewer-views').hidden=!story.mine;$('story-viewer-viewers').innerHTML='';
 $('story-viewer-prev').disabled=index===0;$('story-viewer-next').disabled=index===storyViewerItems.length-1;
 if(!story.mine){const {error}=await supabase.from('story_views').insert({story_id:story.id,viewer_id:session.user.id});if(error&&error.code!=='23505')console.warn('No se pudo registrar la visualización:',error);story.viewed=true;renderStoriesRail()}
 else await loadStoryViewers(story.id)
}
async function loadStoryViewers(storyId){
 const {data,error}=await supabase.from('story_views').select('viewer_id,viewed_at,profiles!story_views_viewer_id_fkey(display_name,avatar_path)').eq('story_id',storyId).order('viewed_at',{ascending:false});
 if(error){console.warn('No se pudieron cargar las visualizaciones:',error);return}
 $('story-viewer-views').textContent=(data||[]).length+' visualizaciones';
 $('story-viewer-viewers').innerHTML=(data||[]).map(v=>'<div class="story-viewer-person"><span>'+esc(initials(v.profiles?.display_name||'M'))+'</span><strong>'+esc(v.profiles?.display_name||'Miembro')+'</strong><small>'+new Date(v.viewed_at).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'})+'</small></div>').join('')||'<small>Aún nadie ha visto este estado.</small>'
}
async function deleteCurrentStory(){
 const story=storyViewerItems[storyViewerIndex];if(!story?.mine)return;
 if(!confirm('¿Eliminar este estado?'))return;
 const {error}=await supabase.from('stories').delete().eq('id',story.id);if(error){toast('No se pudo eliminar el estado.');return}
 if(story.media_path)await supabase.storage.from('story-media').remove([story.media_path]);
 stories=stories.filter(s=>s.id!==story.id);storyViewerItems=storyViewerItems.filter(s=>s.id!==story.id);
 if(!storyViewerItems.length){$('story-viewer-dialog').close()}else{storyViewerIndex=Math.min(storyViewerIndex,storyViewerItems.length-1);await showStoryAt(storyViewerIndex)}
 renderStoriesRail();toast('Estado eliminado.')
}

function render(){renderStoriesRail();renderList();renderHeader();renderDetails();renderMessages();updateAppBadge();syncPushNotifications()}
function selectChat(id){activeId=id;const c=active();c.unread=0;render();app.classList.add('chat-open');if(supabase&&session){loadMessages(id);markGroupRead(id);setupTypingChannel(id)}}
function esc(s=''){return String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
async function signedAvatar(path){if(!path||!supabase)return'';const cached=avatarUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('avatars').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir una foto de perfil:',error);return''}avatarUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
async function signedGroupAvatar(path){if(!path||!supabase)return'';const cached=groupAvatarUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('group-avatars').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir la imagen del grupo:',error);return''}groupAvatarUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
function avatarContent(initialsText,url){return url?`<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:esc(initialsText)}
async function signedAttachment(path){if(!path||!supabase)return'';const cached=attachmentUrlCache.get(path);if(cached&&cached.expires>Date.now())return cached.url;const {data,error}=await supabase.storage.from('attachments').createSignedUrl(path,3600);if(error){console.warn('No se pudo abrir un archivo del chat:',error);return''}attachmentUrlCache.set(path,{url:data.signedUrl,expires:Date.now()+3300000});return data.signedUrl}
function renderAttachment(a){if(!a?.url)return'';const name=esc(a.name||'Archivo'),url=esc(a.url),size=formatFileSize(a.size);if(a.type?.startsWith('audio/'))return`<div class="voice-message"><span class="voice-icon">♫</span><audio controls preload="metadata" src="${url}" aria-label="Nota de voz de ${name}"></audio><small>${size}</small></div>`;if(a.type?.startsWith('image/'))return`<a class="attachment-image" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${name}"><img src="${url}" alt="${name}" loading="lazy"></a>`;const icon=a.type?.startsWith('video/')?'▶':a.type?.startsWith('audio/')?'♫':a.type==='application/pdf'?'PDF':'↧';return`<a class="attachment-file" href="${url}" target="_blank" rel="noopener noreferrer"><span class="attachment-file-icon">${icon}</span><span class="attachment-file-info"><strong>${name}</strong><small>${size}</small></span><span class="attachment-download">↓</span></a>`}
function formatFileSize(size=0){if(size<1024)return`${size} B`;if(size<1024*1024)return`${(size/1024).toFixed(0)} KB`;return`${(size/1024/1024).toFixed(1)} MB`}
function toast(s){const t=$('toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),3500)}
function setAuthMode(mode){authMode=mode;const registering=mode==='register',resetting=mode==='reset';$('display-name-wrap').hidden=!registering;$('invite-code-wrap').hidden=!registering;$('auth-email-wrap').hidden=resetting;$('auth-email').required=!resetting;$('auth-title').textContent=resetting?'Elige una contraseña':registering?'Te guardamos un sitio.':'Qué bueno verte.';$('auth-description').textContent=resetting?'Crea una contraseña nueva para entrar a Ghetto.':registering?'Crea tu cuenta con el código que te pasó el administrador.':'Entra a Ghetto para seguir la conversación.';$('auth-submit').textContent=resetting?'Guardar contraseña':registering?'Crear cuenta':'Entrar';$('auth-mode').hidden=resetting;$('auth-mode').textContent=registering?'Ya tienes cuenta? Entrar':'¿Tienes invitación? Crear cuenta';$('auth-forgot').hidden=mode!=='login';$('auth-password').autocomplete=registering||resetting?'new-password':'current-password';$('auth-error').textContent=''}
function showPasswordRecovery(){authRecoveryMode=true;authReady=false;profile=null;$('auth-gate').hidden=false;$('auth-form').hidden=false;$('auth-footnote').textContent='El enlace de recuperación es personal. No lo compartas con nadie.';setAuthMode('reset')}
function showSetupGate(title,description){$('auth-gate').hidden=false;$('auth-title').textContent=title;$('auth-description').textContent=description;$('auth-form').hidden=true;$('auth-mode').hidden=true;$('auth-footnote').textContent='Tus mensajes y datos solo aparecerán cuando la base de datos esté conectada.'}
async function handleAuthSession(next){
  session=next;
  if(!session){authReady=false;profile=null;chats=[];stories=[];activeId=null;updateAppBadge();syncPushNotifications();$('auth-gate').hidden=false;document.querySelector('.composer-note').textContent='Inicia sesión para ver y enviar mensajes';document.querySelector('.composer-note').classList.remove('connected');paintProfile();render();return}
  if(authReady&&profile?.id===session.user.id)return;
  const {data,error}=await supabase.from('profiles').select('id,display_name,status,role,is_active,avatar_path').eq('id',session.user.id).maybeSingle();
  if(error){console.error('No se pudo validar el perfil, se conserva la sesión:',error);$('auth-gate').hidden=false;$('auth-error').textContent='No se pudo comprobar tu cuenta. Tu sesión sigue guardada; revisa la conexión y vuelve a cargar.';return}
  if(!data||!data.is_active){$('auth-gate').hidden=false;$('auth-error').textContent='Esta cuenta no está activa. Contacta con el administrador.';await supabase.auth.signOut();return}
  profile={...data,avatar_url:await signedAvatar(data.avatar_path)};paintProfile();$('auth-gate').hidden=true;
  document.querySelector('.composer-note').textContent='';document.querySelector('.composer-note').classList.remove('connected');
  await loadGroups(requestedGroupFromUrl||activeId);await loadStories();
  if(requestedGroupFromUrl&&chats.some(c=>c.id===requestedGroupFromUrl)){activeId=requestedGroupFromUrl;app.classList.add('chat-open');history.replaceState({},'',location.pathname)}
  if(activeId){await loadMessages(activeId);if(requestedGroupFromUrl===activeId)await markGroupRead(activeId)}
  if(realtimeChannel)await supabase.removeChannel(realtimeChannel);if(notificationChannel)await supabase.removeChannel(notificationChannel);
  realtimeChannel=supabase.channel('ghetto-messages').on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>{if(payload.new?.group_id===activeId&&document.visibilityState==='visible'){loadMessages(activeId);markGroupRead(activeId)}else loadGroups(activeId)}).on('postgres_changes',{event:'*',schema:'public',table:'group_members'},()=>loadGroups(activeId)).on('postgres_changes',{event:'*',schema:'public',table:'message_reactions'},()=>loadMessages(activeId)).on('postgres_changes',{event:'*',schema:'public',table:'stories'},()=>loadStories()).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')toast('Se perdió la conexión en tiempo real. Reintentando…')});
  notificationChannel=supabase.channel('ghetto-notifications-'+session.user.id).on('postgres_changes',{event:'*',schema:'public',table:'notifications',filter:'user_id=eq.'+session.user.id},()=>loadNotifications()).subscribe();await loadNotifications();
  if(activeId)setupTypingChannel(activeId);authReady=true;render()
}
function paintProfile(){
  $('admin-button').hidden=!isAppAdmin();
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
 if(!supabase||!session||!groupId)return;const target=chats.find(c=>c.id===groupId);if(!target)return;
 const {data,error}=await supabase.from('messages').select('id,user_id,content,attachments,created_at,reply_to_id,edited_at,profiles!messages_user_id_fkey(display_name,avatar_path)').eq('group_id',groupId).order('created_at',{ascending:false}).limit(150);
 if(error){toast('No se pudieron cargar los mensajes');console.error(error);return}
 const rows=(data||[]).reverse(),ids=rows.map(m=>m.id),{data:reactionRows}=ids.length?await supabase.from('message_reactions').select('message_id,user_id,emoji').in('message_id',ids):{data:[]};
 const byId=new Map(rows.map(m=>[m.id,m])),reactionMap=new Map();
 (reactionRows||[]).forEach(r=>{if(!reactionMap.has(r.message_id))reactionMap.set(r.message_id,[]);const list=reactionMap.get(r.message_id);let item=list.find(x=>x.emoji===r.emoji);if(!item){item={emoji:r.emoji,count:0,mine:false};list.push(item)}item.count++;if(r.user_id===session.user.id)item.mine=true});
 target.messages=await Promise.all(rows.map(async m=>{
  const name=m.profiles?.display_name||'Miembro',mine=m.user_id===session.user.id,d=new Date(m.created_at),parent=byId.get(m.reply_to_id);
  const attachments=await Promise.all((Array.isArray(m.attachments)?m.attachments:[]).map(async a=>({...a,url:await signedAttachment(a.path)})));
  return{id:m.id,who:mine?'Tú':name,initials:initials(mine?(profile?.display_name||name):name),avatarUrl:await signedAvatar(m.profiles?.avatar_path),kind:mine?'avatar-me':'avatar-group',text:m.content,attachments,time:d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}),createdAt:m.created_at,mine,replyToId:m.reply_to_id,replyPreview:parent?{who:parent.profiles?.display_name||'Miembro',content:parent.content}:null,editedAt:m.edited_at,reactions:reactionMap.get(m.id)||[]}
 }));
 const pinned=target.pinnedMessageId?byId.get(target.pinnedMessageId):null;
 if(pinned)target.pinnedMessage={id:pinned.id,content:pinned.content};else if(target.pinnedMessageId){const {data:p}=await supabase.from('messages').select('id,content').eq('id',target.pinnedMessageId).maybeSingle();target.pinnedMessage=p||null}else target.pinnedMessage=null;
 if(groupId===activeId)render()
}
async function loadGroups(preferredId=activeId){
  if(!supabase||!session)return;
  const {data:membershipRows,error:membershipError}=await supabase.from('group_members').select('group_id,role').eq('user_id',session.user.id);
  if(membershipError){toast('No se pudieron cargar tus grupos');console.error('Error al cargar membresías:',membershipError);return}
  const roleByGroup=new Map((membershipRows||[]).map(m=>[m.group_id,m.role]));
  let groupQuery=supabase.from('groups').select('id,name,description,avatar_path,created_by,created_at,pinned_message_id').order('created_at',{ascending:true});
  if(!isAppAdmin()){const ids=[...roleByGroup.keys()];if(!ids.length){chats=[];activeId=null;render();return}groupQuery=groupQuery.in('id',ids)}
  const {data:groupRows,error:groupsError}=await groupQuery;
  if(groupsError){toast('No se pudieron cargar los grupos');console.error('Error al cargar grupos:',groupsError);return}
  const {data:settingsRows}=await supabase.from('group_user_settings').select('group_id,is_muted,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,read_at').eq('user_id',session.user.id);
  const settingsByGroup=new Map((settingsRows||[]).map(row=>[row.group_id,row]));
  const loaded=await Promise.all((groupRows||[]).map(async g=>{
    const settings=settingsByGroup.get(g.id)||{is_muted:false,quiet_hours_enabled:false,quiet_hours_start:'23:00',quiet_hours_end:'08:00',read_at:new Date().toISOString()};
    const readAt=settings.read_at||new Date().toISOString();
    const [memberResult,messageResult,unreadResult]=await Promise.all([
      supabase.from('group_members').select('user_id,role,profiles!group_members_user_id_fkey(display_name,avatar_path)').eq('group_id',g.id),
      supabase.from('messages').select('id,user_id,content,attachments,created_at,profiles!messages_user_id_fkey(display_name,avatar_path)').eq('group_id',g.id).order('created_at',{ascending:false}).limit(150),
      supabase.from('messages').select('id',{count:'exact',head:true}).eq('group_id',g.id).neq('user_id',session.user.id).gt('created_at',readAt)
    ]);
    if(memberResult.error)console.error('Error al cargar miembros del grupo:',memberResult.error);
    if(messageResult.error)console.error('Error al cargar mensajes del grupo:',messageResult.error);
    const roster=await Promise.all((memberResult.data||[]).map(async m=>{const name=m.profiles?.display_name||'Miembro';const memberRole=m.role==='owner'?'propietario':m.role==='admin'?'admin del grupo':'miembro';return[initials(name),'avatar-group',name,m.user_id===session.user.id?'tú':memberRole,m.role,await signedAvatar(m.profiles?.avatar_path)]}));
    const messages=await Promise.all((messageResult.data||[]).reverse().map(async m=>{const name=m.profiles?.display_name||'Miembro';const mine=m.user_id===session.user.id;const d=new Date(m.created_at);const attachments=await Promise.all((Array.isArray(m.attachments)?m.attachments:[]).map(async a=>({...a,url:await signedAttachment(a.path)})));return{who:mine?'Tú':name,initials:initials(mine?(profile?.display_name||name):name),avatarUrl:await signedAvatar(m.profiles?.avatar_path),kind:mine?'avatar-me':'avatar-group',text:m.content,attachments,time:d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}),mine}}));
    const memberRole=roleByGroup.get(g.id)||(isAppAdmin()?'admin':null);
    if(unreadResult.error)console.warn('No se pudo calcular el contador de mensajes sin leer:',unreadResult.error);
    const unread=unreadResult.error?(messageResult.data||[]).filter(m=>m.user_id!==session.user.id&&new Date(m.created_at)>new Date(settings.read_at)).length:(unreadResult.count||0);
     return{id:g.id,name:g.name,sub:roster.length+' miembros',description:g.description||'',avatar:initials(g.name)||'GH',avatarPath:g.avatar_path||null,avatarUrl:await signedGroupAvatar(g.avatar_path),kind:'avatar-group',time:'',unread,group:true,createdBy:g.created_by,myRole:memberRole,people:roster,messages,pinnedMessageId:g.pinned_message_id||null,settings,readAt:settings.read_at}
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
    else{await loadGroups(activeId);await refreshMembersList(groupId);if(input.checked)sendPushForGroupAdded(groupId,userId)}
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
    vapidPublicKey=config.vapidPublicKey||null;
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

async function updateLastSeen(){if(!supabase||!session||Date.now()-lastSeenWrite<60000)return;lastSeenWrite=Date.now();const {error}=await supabase.from('profiles').update({last_seen_at:new Date().toISOString()}).eq('id',session.user.id);if(error)console.warn('No se pudo actualizar la última conexión:',error)}
async function markGroupRead(groupId){
 if(!supabase||!session||!groupId)return;
 const readAt=new Date().toISOString(),{error}=await supabase.from('group_user_settings').upsert({group_id:groupId,user_id:session.user.id,read_at:readAt,updated_at:readAt},{onConflict:'group_id,user_id'});
 if(error){console.warn(error);return}const c=chats.find(x=>x.id===groupId);if(c){c.readAt=readAt;c.unread=0;renderList();if(groupId===activeId)renderMessages()}updateAppBadge();syncPushNotifications()
}
function startReply(messageId){
 const m=active().messages.find(x=>x.id===messageId);if(!m)return;
 currentReply={id:m.id,who:m.who,content:m.text||'Archivo adjunto'};renderReplyPreview();$('message-input').focus()
}
function renderReplyPreview(){
 const box=$('reply-preview');if(!currentReply){box.hidden=true;box.innerHTML='';return}
 box.hidden=false;box.innerHTML='<div class="reply-preview-copy"><strong>Respondiendo a '+esc(currentReply.who)+'</strong><small>'+esc(currentReply.content)+'</small></div><button type="button" aria-label="Cancelar respuesta">×</button>';
 box.querySelector('button').addEventListener('click',()=>{currentReply=null;renderReplyPreview()})
}
async function toggleReaction(messageId,emoji){
 if(!REACTION_EMOJIS.includes(emoji)||!session)return;
 const existing=active().messages.find(m=>m.id===messageId)?.reactions?.find(r=>r.emoji===emoji&&r.mine),query=supabase.from('message_reactions');
 const result=existing?await query.delete().eq('message_id',messageId).eq('user_id',session.user.id).eq('emoji',emoji):await query.insert({message_id:messageId,user_id:session.user.id,emoji});
 if(result.error){toast('No se pudo guardar la reacción');console.error(result.error);return}await loadMessages(activeId)
}
async function pinMessage(messageId){
 const c=active();if(!canManageGroup(c))return;
 const {error}=await supabase.from('groups').update({pinned_message_id:messageId}).eq('id',c.id);
 if(error){toast('No se pudo fijar el mensaje');return}c.pinnedMessageId=messageId||null;await loadMessages(c.id);toast(messageId?'Mensaje fijado':'Mensaje desfijado')
}
function openMessageSearch(){if(!activeId)return;$('message-search-input').value='';$('message-search-results').innerHTML='';$('message-search-dialog').showModal();$('message-search-input').focus()}
let messageSearchTimer;
function searchMessageHistory(){
 clearTimeout(messageSearchTimer);messageSearchTimer=setTimeout(async()=>{
  const term=$('message-search-input').value.trim(),box=$('message-search-results');if(term.length<2){box.innerHTML='';return}
  const {data,error}=await supabase.from('messages').select('id,content,created_at,profiles!messages_user_id_fkey(display_name)').eq('group_id',activeId).ilike('content','%'+term+'%').order('created_at',{ascending:false}).limit(30);
  if(error){box.innerHTML='<div class="empty">No se pudo buscar en el historial.</div>';return}
  box.innerHTML=(data||[]).map(m=>'<div class="search-result"><small>'+esc(m.profiles?.display_name||'Miembro')+' · '+new Date(m.created_at).toLocaleString('es-ES')+'</small><p>'+esc(m.content)+'</p><button type="button" data-search-result="'+esc(m.id)+'">Ir al mensaje</button></div>').join('')||'<div class="empty">No hay coincidencias.</div>';
  box.querySelectorAll('[data-search-result]').forEach(b=>b.addEventListener('click',async()=>{const id=b.dataset.searchResult;$('message-search-dialog').close();await openSearchResult(id)}))
 },250)
}
async function openSearchResult(id){
 const c=active();let m=c.messages.find(x=>x.id===id);
 if(!m){
  const {data:row,error}=await supabase.from('messages').select('id,user_id,content,attachments,created_at,reply_to_id,edited_at,profiles!messages_user_id_fkey(display_name,avatar_path)').eq('id',id).maybeSingle();
  if(error||!row){toast('No se pudo abrir ese mensaje');return}
  let parent=null;if(row.reply_to_id){const {data:p}=await supabase.from('messages').select('id,content,profiles!messages_user_id_fkey(display_name)').eq('id',row.reply_to_id).maybeSingle();parent=p}
  const {data:reactions}=await supabase.from('message_reactions').select('message_id,user_id,emoji').eq('message_id',id);
  const reactionList=[];(reactions||[]).forEach(r=>{let item=reactionList.find(x=>x.emoji===r.emoji);if(!item){item={emoji:r.emoji,count:0,mine:false};reactionList.push(item)}item.count++;if(r.user_id===session.user.id)item.mine=true});
  const mine=row.user_id===session.user.id,name=row.profiles?.display_name||'Miembro',d=new Date(row.created_at),attachments=await Promise.all((row.attachments||[]).map(async a=>({...a,url:await signedAttachment(a.path)})));
  m={id:row.id,who:mine?'Tú':name,initials:initials(mine?(profile?.display_name||name):name),avatarUrl:await signedAvatar(row.profiles?.avatar_path),kind:mine?'avatar-me':'avatar-group',text:row.content,attachments,time:d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}),createdAt:row.created_at,mine,replyToId:row.reply_to_id,replyPreview:parent?{who:parent.profiles?.display_name||'Miembro',content:parent.content}:null,editedAt:row.edited_at,reactions:reactionList};
  c.messages.push(m);c.messages.sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt))
 }
 renderMessages();document.getElementById('message-'+id)?.scrollIntoView({behavior:'smooth',block:'center'})
}
async function openGroupPreferences(){
 const c=active();if(!c.id)return;const {data}=await supabase.from('group_user_settings').select('is_muted,quiet_hours_enabled,quiet_hours_start,quiet_hours_end').eq('group_id',c.id).eq('user_id',session.user.id).maybeSingle();
 $('group-prefs-title').textContent='Avisos · '+c.name;$('group-muted').checked=Boolean(data?.is_muted);$('quiet-enabled').checked=Boolean(data?.quiet_hours_enabled);$('quiet-start').value=String(data?.quiet_hours_start||'23:00').slice(0,5);$('quiet-end').value=String(data?.quiet_hours_end||'08:00');$('group-prefs-error').textContent='';$('group-prefs-dialog').showModal()
}
async function saveGroupPreferences(event){
 event.preventDefault();const c=active();if(!c.id)return;const button=$('group-prefs-save');button.disabled=true;$('group-prefs-error').textContent='';
 const values={group_id:c.id,user_id:session.user.id,is_muted:$('group-muted').checked,quiet_hours_enabled:$('quiet-enabled').checked,quiet_hours_start:$('quiet-start').value||'23:00',quiet_hours_end:$('quiet-end').value||'08:00',updated_at:new Date().toISOString()};
 const {error}=await supabase.from('group_user_settings').upsert(values,{onConflict:'group_id,user_id'});
 if(error){$('group-prefs-error').textContent='No se pudieron guardar las preferencias.';console.error(error)}else{c.settings=values;$('group-prefs-dialog').close();renderDetails();toast('Preferencias actualizadas')}button.disabled=false
}
async function loadNotifications(){
 if(!supabase||!session)return;const {data,error}=await supabase.from('notifications').select('id,group_id,message_id,type,title,body,created_at,read_at').order('created_at',{ascending:false}).limit(80);
 if(error){console.error(error);return}notifications=data||[];const unread=notifications.filter(n=>!n.read_at).length;$('notification-count').hidden=!unread;$('notification-count').textContent=unread>99?'99+':String(unread);
 $('notifications-list').innerHTML=notifications.map(n=>'<div class="notification-item '+(n.read_at?'':'unread-item')+'"><div class="notification-item-copy"><strong>'+esc(n.title)+'</strong><small>'+esc(n.body)+' · '+new Date(n.created_at).toLocaleString('es-ES')+'</small></div><button type="button" data-notification-open="'+esc(n.id)+'">'+(n.read_at?'Ver':'Abrir')+'</button></div>').join('');
 $('notifications-list').querySelectorAll('[data-notification-open]').forEach(b=>b.addEventListener('click',()=>openNotification(b.dataset.notificationOpen)))
}
async function openNotification(id){
 const item=notifications.find(n=>n.id===id);if(!item)return;await supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('id',id);$('notifications-dialog').close();await loadNotifications();if(item.group_id&&chats.some(c=>c.id===item.group_id))selectChat(item.group_id)
}
async function markAllNotificationsRead(){
 if(!supabase||!session)return;const {error}=await supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('user_id',session.user.id).is('read_at',null);
 if(error){toast('No se pudieron marcar como leídas');return}await loadNotifications();toast('Notificaciones marcadas como leídas')
}
function base64UrlToBytes(value){
 const padding='='.repeat((4-value.length%4)%4),base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
}
async function enablePush(){
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)){toast('Este dispositivo o navegador no admite notificaciones push.');return}
 if(!vapidPublicKey){toast('Falta configurar la clave pública VAPID en Netlify.');return}
 const button=$('push-enable');button.disabled=true;
 try{
  const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Has bloqueado las notificaciones en el navegador.');
  const registration=await navigator.serviceWorker.ready;let subscription=await registration.pushManager.getSubscription();
  if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(vapidPublicKey)});
  const data=subscription.toJSON(),{error}=await supabase.from('push_subscriptions').upsert({user_id:session.user.id,endpoint:data.endpoint,subscription:data,updated_at:new Date().toISOString()},{onConflict:'endpoint'});
  if(error)throw error;updateAppBadge();toast('Notificaciones push activadas en este dispositivo.');button.textContent='Avisos activados'
 }catch(error){toast(error.message||'No se pudieron activar las notificaciones.');console.error(error)}finally{button.disabled=false}
}
async function sendPushForGroupAdded(groupId,targetUserId){try{const {data}=await supabase.auth.getSession();await fetch('/.netlify/functions/push-notify',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+data.session.access_token},body:JSON.stringify({type:'group_added',groupId,targetUserId})})}catch(error){console.warn(error)}}
async function sendPushForMessage(groupId,messageId){
 try{const {data}=await supabase.auth.getSession();await fetch('/.netlify/functions/push-notify',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+data.session.access_token},body:JSON.stringify({groupId,messageId})})}catch(error){console.warn(error)}
}
async function setupTypingChannel(groupId){
 if(typingChannel){await supabase.removeChannel(typingChannel);typingChannel=null}$('typing-indicator').textContent='';typingActive=false;if(!groupId||!session)return;
 typingChannel=supabase.channel('ghetto-typing:'+groupId,{config:{private:true,presence:{key:session.user.id}}}).on('presence',{event:'sync'},()=>{
  const state=typingChannel.presenceState(),names=[];Object.entries(state).forEach(([id,rows])=>{if(id!==session.user.id&&rows.some(x=>x.typing))names.push(rows[0]?.name||'Alguien')});
  $('typing-indicator').textContent=names.length?names.slice(0,2).join(' y ')+(names.length===1?' está escribiendo…':' están escribiendo…'):''
 }).subscribe(status=>{if(status==='SUBSCRIBED')typingChannel.track({name:profile?.display_name||'Miembro',typing:false})})
}
function signalTyping(){
 if(!typingChannel||!session)return;if(!typingActive){typingActive=true;typingChannel.track({name:profile?.display_name||'Miembro',typing:true})}
 clearTimeout(typingTimer);typingTimer=setTimeout(()=>{typingActive=false;typingChannel?.track({name:profile?.display_name||'Miembro',typing:false})},1800)
}
async function adminRequest(action,payload={}){
 const {data,error}=await supabase.auth.getSession();if(error||!data.session)throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
 const response=await fetch('/.netlify/functions/admin',{method:action==='overview'?'GET':'POST',headers:{authorization:'Bearer '+data.session.access_token,'content-type':'application/json'},body:action==='overview'?undefined:JSON.stringify({action,...payload})});
 const result=await response.json();if(!response.ok)throw new Error(result.error||'No se pudo completar la acción.');return result
}
async function openAdminPanel(){if(!isAppAdmin())return;$('admin-dialog').showModal();await loadAdminPanel()}
async function loadAdminPanel(){
 $('admin-panel-users').innerHTML='<div class="empty">Cargando usuarios…</div>';
 try{adminData=await adminRequest('overview');renderAdminPanel()}catch(error){$('admin-panel-users').innerHTML='<div class="empty">'+esc(error.message)+'</div>'}
}
function switchAdminTab(tab){
 document.querySelectorAll('[data-admin-tab]').forEach(b=>b.classList.toggle('active',b.dataset.adminTab===tab));['users','invites','activity'].forEach(name=>$('admin-panel-'+name).hidden=name!==tab);if(!adminData)loadAdminPanel()
}
function renderAdminPanel(){
 if(!adminData)return;
 $('admin-panel-users').innerHTML=(adminData.users||[]).map(u=>'<div class="admin-user-row"><div class="avatar avatar-group">'+esc(initials(u.display_name))+'</div><div class="admin-row-copy"><strong>'+esc(u.display_name)+'</strong><small>'+esc(u.email)+' · '+(u.is_active?'Activa':'Bloqueada')+' · '+(u.last_seen_at?'Última conexión '+new Date(u.last_seen_at).toLocaleString('es-ES'):'Sin conexión registrada')+'</small></div><div class="admin-row-actions"><select data-user-role="'+esc(u.id)+'"><option value="member" '+(u.role==='member'?'selected':'')+'>Miembro</option><option value="admin" '+(u.role==='admin'?'selected':'')+'>Admin</option></select><button type="button" data-user-action="'+(u.is_active?'block':'unblock')+'" data-user-id="'+esc(u.id)+'">'+(u.is_active?'Bloquear':'Reactivar')+'</button><button type="button" class="danger" data-user-action="delete" data-user-id="'+esc(u.id)+'">Eliminar</button></div></div>').join('')||'<div class="empty">No hay usuarios.</div>';
 const inviteRows=(adminData.invites||[]).map(i=>{const state=i.redeemed_at?'Utilizada':new Date(i.expires_at)<new Date()?'Caducada':'Pendiente';return '<div class="admin-invite-row"><div class="admin-row-copy"><strong>'+state+'</strong><small>Creada '+new Date(i.created_at).toLocaleString('es-ES')+' · Caduca '+new Date(i.expires_at).toLocaleString('es-ES')+'</small></div>'+(!i.redeemed_at&&state==='Pendiente'?'<button type="button" data-revoke-invite="'+esc(i.id)+'">Revocar</button>':'')+'</div>'}).join('')||'<div class="empty">No hay invitaciones.</div>';
  $('admin-panel-invites').innerHTML='<button type="button" class="auth-submit" id="admin-create-invite">Crear invitación</button>'+inviteRows;
  $('admin-create-invite')?.addEventListener('click',createInvite);
  const labels={user_blocked:'Bloqueó una cuenta',user_unblocked:'Reactivó una cuenta',user_deleted:'Eliminó una cuenta',user_role_changed:'Cambió un rol',invite_revoked:'Revocó una invitación',invite_created:'Creó una invitación',group_created:'Creó un grupo',group_updated:'Actualizó un grupo',group_deleted:'Eliminó un grupo',member_added:'Añadió a alguien a un grupo',member_removed:'Quitó a alguien de un grupo'};
 $('admin-panel-activity').innerHTML=(adminData.activity||[]).map(a=>'<div class="activity-row"><div class="activity-copy"><strong>'+esc(labels[a.action]||a.action)+'</strong><small>'+esc(a.actor_name||'Sistema')+' · '+new Date(a.created_at).toLocaleString('es-ES')+' · '+esc(a.target_name||a.details?.name||a.details?.role||'')+'</small></div></div>').join('')||'<div class="empty">Todavía no hay actividad administrativa registrada.</div>';
 $('admin-panel-users').querySelectorAll('[data-user-action]').forEach(button=>button.addEventListener('click',async()=>{
  const action=button.dataset.userAction,id=button.dataset.userId;if(action==='delete'&&!confirm('¿Eliminar definitivamente esta cuenta? Se borrarán también sus mensajes y pertenencias a grupos.'))return;if(action==='block'&&!confirm('¿Bloquear esta cuenta? Dejará de acceder a Ghetto.'))return;
  button.disabled=true;try{await adminRequest(action,{userId:id});await loadAdminPanel();toast(action==='delete'?'Cuenta eliminada':action==='block'?'Cuenta bloqueada':'Cuenta reactivada')}catch(error){toast(error.message);button.disabled=false}
 }));
 $('admin-panel-users').querySelectorAll('[data-user-role]').forEach(select=>select.addEventListener('change',async()=>{try{await adminRequest('set_role',{userId:select.dataset.userRole,role:select.value});await loadAdminPanel();toast('Rol actualizado')}catch(error){toast(error.message);await loadAdminPanel()}}));
 $('admin-panel-invites').querySelectorAll('[data-revoke-invite]').forEach(button=>button.addEventListener('click',async()=>{if(!confirm('¿Revocar esta invitación?'))return;button.disabled=true;try{await adminRequest('revoke_invite',{inviteId:button.dataset.revokeInvite});await loadAdminPanel();toast('Invitación revocada')}catch(error){toast(error.message);button.disabled=false}}))
}

const allowedAttachmentTypes=new Set(['image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain','application/zip','application/x-zip-compressed','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','video/mp4','video/webm','audio/mpeg','audio/ogg','audio/wav','audio/webm']);
function chooseAttachments(){if(!session){toast('Inicia sesión para adjuntar archivos');return}if(!activeId){toast('Abre un grupo antes de adjuntar archivos');return}$('attachment-input').click()}
function addAttachments(fileList){for(const file of fileList){if(!allowedAttachmentTypes.has(file.type)){toast(`No se admite el formato de ${file.name}. Prueba con una imagen, PDF, documento, audio o vídeo.`);continue}if(file.size>10*1024*1024){toast(`${file.name} supera el límite de 10 MB.`);continue}if(pendingFiles.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))continue;if(pendingFiles.length>=5){toast('Puedes adjuntar hasta 5 archivos por mensaje.');break}if(pendingFiles.reduce((sum,f)=>sum+f.size,0)+file.size>20*1024*1024){toast('El total de archivos por mensaje no puede superar 20 MB.');break}pendingFiles.push(file)}renderPendingAttachments()}
function renderPendingAttachments(){const tray=$('attachment-preview');tray.hidden=!pendingFiles.length&&!voiceBlob;tray.innerHTML=(voiceBlob?'<div class="pending-attachment voice-pending"><span class="pending-file-icon">♫</span><span class="pending-file-copy"><strong>Nota de voz</strong><small>Escúchala antes de enviarla</small></span><audio controls src="'+esc(voicePreviewUrl||'')+'"></audio><button type="button" data-remove-voice aria-label="Cancelar nota de voz">×</button></div>':'')+pendingFiles.map((file,index)=>`<div class="pending-attachment"><span class="pending-file-icon">${file.type.startsWith('image/')?'▧':file.type.startsWith('video/')?'▶':'↧'}</span><span class="pending-file-copy"><strong>${esc(file.name)}</strong><small>${formatFileSize(file.size)}</small></span><button type="button" data-remove-file="${index}" aria-label="Quitar ${esc(file.name)}">×</button></div>`).join('');tray.querySelectorAll('[data-remove-file]').forEach(button=>button.addEventListener('click',()=>{pendingFiles.splice(Number(button.dataset.removeFile),1);renderPendingAttachments()}));tray.querySelector('[data-remove-voice]')?.addEventListener('click',clearVoiceDraft)}
function clearVoiceDraft(){if(voicePreviewUrl){URL.revokeObjectURL(voicePreviewUrl);voicePreviewUrl=null}voiceBlob=null;renderPendingAttachments()}
function updateVoiceButton(){const b=$('voice-button');if(!b)return;const recording=!!voiceRecorder&&voiceRecorder.state==='recording';b.classList.toggle('is-recording',recording);b.textContent=recording?'■':'🎙';b.setAttribute('aria-label',recording?'Detener grabación':'Grabar nota de voz');b.title=recording?'Detener grabación':'Grabar nota de voz'}
async function toggleVoiceRecording(){
 if(voiceRecorder?.state==='recording'){voiceRecorder.stop();return}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast('Tu navegador no permite grabar audio. Actualiza Safari o utiliza otro navegador.');return}
 if(voiceBlob)clearVoiceDraft();
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported?.(type));
  voiceChunks=[];voiceRecorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);voiceStartedAt=Date.now();
  voiceRecorder.ondataavailable=e=>{if(e.data?.size)voiceChunks.push(e.data)};
  voiceRecorder.onerror=()=>{stream.getTracks().forEach(t=>t.stop());voiceRecorder=null;clearInterval(voiceTimer);updateVoiceButton();toast('No se pudo grabar el audio.')};
  voiceRecorder.onstop=()=>{clearInterval(voiceTimer);stream.getTracks().forEach(t=>t.stop());const type=voiceRecorder?.mimeType||mime||'audio/webm';const blob=new Blob(voiceChunks,{type});voiceRecorder=null;updateVoiceButton();if(blob.size){if(blob.size>10*1024*1024){toast('La nota de voz supera los 10 MB.');return}voiceBlob=blob;voicePreviewUrl=URL.createObjectURL(blob);renderPendingAttachments()}else toast('La grabación está vacía.')};
  voiceRecorder.start(250);updateVoiceButton();toast('Grabando… Pulsa el micrófono para terminar.');
  clearInterval(voiceTimer);voiceTimer=setInterval(()=>{if((Date.now()-voiceStartedAt)/1000>=120){toast('Has alcanzado el límite de 2 minutos.');voiceRecorder?.stop()}},250)
 }catch(error){console.warn('No se pudo acceder al micrófono:',error);toast(error.name==='NotAllowedError'?'Permite el acceso al micrófono para grabar.':'No se pudo iniciar la grabación.')}
}
let mentionMatches=[],mentionActiveIndex=0,mentionRange=null;
function hideMentionSuggestions(){const box=$('mention-suggestions');if(box){box.hidden=true;box.innerHTML=''}mentionMatches=[];mentionRange=null}
function updateMentionSuggestions(){
 const input=$('message-input'),box=$('mention-suggestions'),value=input.value,caret=input.selectionStart??value.length,before=value.slice(0,caret),match=before.match(/(^|\s)@([^@\n]*)$/);
 if(!match){hideMentionSuggestions();return}
 const query=match[2].trim().toLocaleLowerCase('es'),start=caret-match[2].length-1;
 const people=(active()?.people||[]).filter(person=>person&&person[2]&&person[2]!== (profile?.display_name||'')).map(person=>({name:person[2],avatar:person[5]||'',initials:person[0]||initials(person[2])}));
 mentionMatches=people.filter(person=>!query||person.name.toLocaleLowerCase('es').includes(query)).slice(0,7);
 if(!mentionMatches.length){hideMentionSuggestions();return}
 mentionRange={start,end:caret};mentionActiveIndex=0;box.innerHTML=mentionMatches.map((person,index)=>'<button type="button" class="mention-option '+(index===0?'active':'')+'" data-mention-index="'+index+'"><span class="mention-avatar">'+(person.avatar?'<img src="'+esc(person.avatar)+'" alt="">':esc(person.initials))+'</span><span>'+esc(person.name)+'</span></button>').join('');box.hidden=false;
 box.querySelectorAll('[data-mention-index]').forEach(button=>button.addEventListener('mousedown',event=>event.preventDefault()));
 box.querySelectorAll('[data-mention-index]').forEach(button=>button.addEventListener('click',()=>insertMention(Number(button.dataset.mentionIndex))));
}
function insertMention(index){
 const input=$('message-input'),person=mentionMatches[index];if(!person||!mentionRange)return;
 const value=input.value,insert='@'+person.name+' ';
 input.value=value.slice(0,mentionRange.start)+insert+value.slice(mentionRange.end);
 const caret=mentionRange.start+insert.length;hideMentionSuggestions();input.focus();input.setSelectionRange(caret,caret);signalTyping();
}
function handleMentionKeys(event){
 if($('mention-suggestions').hidden)return;
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();mentionActiveIndex=(mentionActiveIndex+(event.key==='ArrowDown'?1:-1)+mentionMatches.length)%mentionMatches.length;$('mention-suggestions').querySelectorAll('.mention-option').forEach((button,index)=>button.classList.toggle('active',index===mentionActiveIndex))}
 else if(event.key==='Enter'||event.key==='Tab'){if(mentionMatches.length){event.preventDefault();insertMention(mentionActiveIndex)}}
 else if(event.key==='Escape')hideMentionSuggestions();
}
async function sendMessage(e){
  e.preventDefault();const input=$('message-input'),text=input.value.trim();if(!text&&!pendingFiles.length&&!voiceBlob)return;
  if(!supabase||!session){toast('Inicia sesión para enviar mensajes');return}if(!activeId){toast('Abre un grupo antes de enviar mensajes');return}
  const groupId=activeId,files=[...pendingFiles,...(voiceBlob?[new File([voiceBlob],`nota-de-voz-${Date.now()}.${voiceBlob.type.includes('mp4')?'mp4':voiceBlob.type.includes('ogg')?'ogg':'webm'}`,{type:voiceBlob.type||'audio/webm'})]:[])],button=document.querySelector('.send-button'),uploadedPaths=[];button.disabled=true;
  try{
    const attachments=[];
    for(const file of files){const safeName=file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-100)||'archivo';const path=`${session.user.id}/${crypto.randomUUID()}_${safeName}`;const {error}=await supabase.storage.from('attachments').upload(path,file,{contentType:file.type,cacheControl:'3600',upsert:false});if(error)throw new Error(`No se pudo subir ${file.name}: ${error.message}`);uploadedPaths.push(path);attachments.push({path,name:file.name,type:file.type,size:file.size})}
    const {data:inserted,error}=await supabase.from('messages').insert({group_id:groupId,user_id:session.user.id,content:text||(voiceBlob?'🎙️ Nota de voz':'Se compartió un archivo'),attachments,reply_to_id:currentReply?.id||null}).select('id').single();if(error)throw error;
    input.value='';hideMentionSuggestions();pendingFiles=[];$('attachment-input').value='';clearVoiceDraft();currentReply=null;renderReplyPreview();renderPendingAttachments();await loadMessages(groupId);markGroupRead(groupId);sendPushForMessage(groupId,inserted.id)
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

$('story-form').addEventListener('submit',publishStory);$('story-media').addEventListener('change',()=>{$('story-media-name').textContent=$('story-media').files?.[0]?.name||'Opcional · Foto o vídeo (máx. 50 MB)'});$('story-viewer-close').addEventListener('click',()=>$('story-viewer-dialog').close());$('story-viewer-prev').addEventListener('click',()=>showStoryAt(storyViewerIndex-1));$('story-viewer-next').addEventListener('click',()=>showStoryAt(storyViewerIndex+1));$('story-viewer-delete').addEventListener('click',deleteCurrentStory);setInterval(()=>{if(session&&document.visibilityState==='visible')loadStories()},60000);$('composer').addEventListener('submit',sendMessage);$('voice-button').addEventListener('click',toggleVoiceRecording);$('message-input').addEventListener('input',()=>{signalTyping();updateMentionSuggestions()});$('message-input').addEventListener('keydown',handleMentionKeys);$('message-input').addEventListener('blur',()=>setTimeout(hideMentionSuggestions,140));$('attachment-input').addEventListener('change',e=>{addAttachments(e.target.files);e.target.value=''});document.querySelector('.attach-button').addEventListener('click',chooseAttachments);$('search').addEventListener('input',renderList);$('new-chat').addEventListener('click',()=>openGroupDialog());
$('invite-copy').addEventListener('click',copyInviteLink);$('invite-share').addEventListener('click',shareInviteLink);$('invite-close').addEventListener('click',()=>$('invite-dialog').close());$('invite-done').addEventListener('click',()=>$('invite-dialog').close());
$('filter-button').addEventListener('click',()=>toast('Mostrando todos tus grupos'));$('profile-edit').addEventListener('click',openProfileEditor);$('profile-form').addEventListener('submit',saveProfile);$('profile-avatar-input').addEventListener('change',previewChosenPhoto);$('profile-display-name').addEventListener('input',()=>{if(!$('profile-avatar-input').files?.length)setProfilePhotoPreview(profile?.avatar_url)});$('profile-dialog').addEventListener('close',()=>{if(profilePreviewUrl){URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null}});$('profile-close').addEventListener('click',()=>$('profile-dialog').close());$('profile-cancel').addEventListener('click',()=>$('profile-dialog').close());$('group-form').addEventListener('submit',saveGroup);$('group-avatar-input').addEventListener('change',previewGroupPhoto);$('group-name-input').addEventListener('input',()=>{if(!$('group-avatar-input').files?.length)setGroupPhotoPreview(active()?.avatarUrl||'',$('group-name-input').value||'GH')});$('group-dialog').addEventListener('close',()=>{if(groupPhotoPreviewUrl){URL.revokeObjectURL(groupPhotoPreviewUrl);groupPhotoPreviewUrl=null}});$('group-close').addEventListener('click',()=>$('group-dialog').close());$('group-cancel').addEventListener('click',()=>$('group-dialog').close());$('members-close').addEventListener('click',()=>$('members-dialog').close());$('profile-logout').addEventListener('click',async()=>{if(supabase&&session){try{const registration=await navigator.serviceWorker?.ready,subscription=await registration?.pushManager?.getSubscription();if(subscription){await supabase.from('push_subscriptions').delete().eq('endpoint',subscription.endpoint);await subscription.unsubscribe()}}catch(error){console.warn('No se pudo retirar la suscripción push:',error)}await supabase.auth.signOut();return}toast('Inicia sesión para cerrar tu cuenta')});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
$('notifications-button').addEventListener('click',()=>{$('notifications-dialog').showModal();loadNotifications()});$('admin-button').addEventListener('click',openAdminPanel);$('notifications-read-all').addEventListener('click',markAllNotificationsRead);$('push-enable').addEventListener('click',enablePush);$('message-search-input').addEventListener('input',searchMessageHistory);$('group-prefs-form').addEventListener('submit',saveGroupPreferences);document.querySelectorAll('[data-close-dialog]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.closeDialog).close()));document.querySelectorAll('[data-admin-tab]').forEach(b=>b.addEventListener('click',()=>switchAdminTab(b.dataset.adminTab)));document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){updateLastSeen();if(session)loadGroups(activeId)}});window.addEventListener('focus',updateLastSeen);render();initializeBackend();
