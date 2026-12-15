zip.configure({useWebWorkers:false});
const $=id=>document.getElementById(id), audio=$('audio');
let reader,entries=[],tracks=[],password='',url,serial=0,current=-1,cues=[],plain='';
let savedId=null, storageEpoch=0, lastSave=0;
const groups=new Map(); let activeId=null;
let selectedId=null;
const tracksPerPage=50;
const controls=$('controls');
const subtitles=$('subtitle');
const showControlsButton=$('show-controls');
const controlsTimeout=30000;
const subtitleTimeout=10000;
const subtitleClickCount=3;
const revealClickCount=5;
let controlsTimer;
let controlsDeadline=0;
let subtitleTimer;
let subtitleDeadline=0;
let revealClicks=0;
let subtitleClicks=0;
let revealPointerType='';
let blockedPlaybackToken=null;

function hideControls(){
 const focused=document.activeElement;
 const restoreFocus=controls.contains(focused)||$('zip-menu').contains(focused);
 clearTimeout(controlsTimer);
 closeZipMenu();
 revealClicks=0;
 subtitleClicks=0;
 controls.hidden=true;
 showControlsButton.hidden=false;
 if(restoreFocus&&document.hasFocus())showControlsButton.focus({preventScroll:true});
}

function showControls(){
 const wasHidden=controls.hidden;
 const moveFocus=document.activeElement===showControlsButton;
 controls.hidden=false;
 showControlsButton.hidden=true;
 if(moveFocus)controls.focus({preventScroll:true});
 if(wasHidden)revealCurrentTrack();
 clearTimeout(controlsTimer);
 controlsDeadline=Date.now()+controlsTimeout;
 controlsTimer=setTimeout(hideControls,controlsTimeout);
}

function setSubtitlesVisible(visible){
 clearTimeout(subtitleTimer);
 subtitles.hidden=!visible;
 $('toggle').setAttribute('aria-pressed',String(visible));
 if(visible){
  subtitleDeadline=Date.now()+subtitleTimeout;
  subtitleTimer=setTimeout(()=>setSubtitlesVisible(false),subtitleTimeout);
 }else subtitleClicks=0;
}

showControlsButton.onpointerdown=event=>{revealPointerType=event.pointerType;};
showControlsButton.onclick=event=>{
 if(!controls.hidden)return;
 if(blockedPlaybackToken===serial&&audio.paused)void resumePlayback();
 const pointerType=event.pointerType||(event.detail>0?revealPointerType:'');
 revealPointerType='';
 revealClicks++;
 if(pointerType==='mouse'&&++subtitleClicks===subtitleClickCount)setSubtitlesVisible(true);
 if(revealClicks===revealClickCount)showControls();
};
function refreshControlsTimeout(){if(!controls.hidden)showControls();}
for(const event of ['pointerdown','keydown']){
 document.addEventListener(event,refreshControlsTimeout);
}
for(const event of ['input','change'])controls.addEventListener(event,refreshControlsTimeout);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)return;
 const now=Date.now();
 if(!subtitles.hidden&&now>=subtitleDeadline)setSubtitlesVisible(false);
 if(!controls.hidden&&now>=controlsDeadline)hideControls();
});
function selectLibrary(id){
 selectedId=id;
 drawGroups();
 const g=groups.get(id);
 if(g?.archive&&g.password===undefined){
  if(id===activeId)$('unlock').hidden=false;
  else void activate(id,false);
  return;
 }
 $('unlock').hidden=true;
 if(g&&!g.tracks)void loadGroupIndex(g);
 else revealCurrentTrack();
}
function drawGroups(){
 const nav=$('zip-list');
 const list=$('library');
 const group=groups.get(selectedId);
 const page=group?.page||0;
 const scrollTop=list.dataset.zipId===group?.id&&list.dataset.page===String(page)?list.scrollTop:0;
 nav.replaceChildren();
 list.replaceChildren();
 list.dataset.zipId=group?.id||'';
 list.dataset.page=String(page);

 for(const item of groups.values()){
  const button=document.createElement('button');
  button.textContent=item.name.split('/').pop();
  if(button.textContent!==item.name){
   button.title=item.name;
   button.setAttribute('aria-label',item.name);
  }
  button.dataset.zipId=item.id;
  button.setAttribute('aria-haspopup','menu');
  button.setAttribute('aria-pressed',String(item.id===selectedId));
  button.onclick=()=>selectLibrary(item.id);
  nav.append(button);
 }

 $('zip-status').textContent=group?.error||(group?.loading
  ?'Loading playlist…'
  :group?.tracks?(group.saved?'Remembered ZIP':'Session ZIP')+' · '+group.tracks.length+' tracks':'');
 if(!group?.tracks)return;

 const start=page*tracksPerPage;
 for(const [offset,track] of group.tracks.slice(start,start+tracksPerPage).entries()){
  const index=start+offset;
  const button=document.createElement('button');
  button.textContent=track.key+' / '+track.name;
  button.dataset.track=index;
  button.dataset.group=group.id;
  if(group.id===activeId&&index===current)button.setAttribute('aria-current','true');
  button.onclick=async()=>{
   if(activeId!==group.id)await activate(group.id,false);
   if(activeId===group.id)await play(index);
  };
  list.append(button);
 }

 if(group.tracks.length>tracksPerPage){
  const label=document.createElement('p');
  label.textContent='Page '+(page+1)+' of '+Math.ceil(group.tracks.length/tracksPerPage);
  list.append(label);
  for(const [label,delta] of [['Previous page',-1],['Next page',1]]){
   const button=document.createElement('button');
   button.textContent=label;
   const destination=page+delta;
   button.disabled=destination<0||destination*tracksPerPage>=group.tracks.length;
   button.onclick=()=>{group.page=destination;drawGroups();};
   list.append(button);
  }
 }
 list.scrollTop=scrollTop;
}

function revealCurrentTrack(){
 const group=groups.get(activeId);
 if(activeId!==selectedId||!group?.tracks?.[current])return;
 const page=Math.floor(current/tracksPerPage);
 if((group.page||0)!==page){
  group.page=page;
  drawGroups();
 }
 const list=$('library');
 const button=list.querySelector(`[data-track="${current}"]`);
 if(!button)return;
 const previous=list.querySelector('[aria-current]');
 if(previous!==button){
  previous?.removeAttribute('aria-current');
  button.setAttribute('aria-current','true');
 }
 const bounds=button.getBoundingClientRect();
 const viewTop=list.getBoundingClientRect().top+list.clientTop;
 const viewBottom=viewTop+list.clientHeight;
 if(bounds.top<viewTop)list.scrollTop+=bounds.top-viewTop;
 else if(bounds.bottom>viewBottom)list.scrollTop+=bounds.bottom-viewBottom;
}
async function activate(id,restore=true){saveProgress();const g=groups.get(id);if(!g||g.deleting)return;if(id===activeId)return;const token=++serial;$('unlock').hidden=true;$('resume').hidden=true;activeId=null;savedId=null;release();current=-1;tracks=[];drawGroups();status('Opening ZIP…');try{let record=g;if(!g.archive){record=await storage((st,done)=>{const r=st.get('zip:'+id);r.onsuccess=()=>done(r.result);});}if(token!==serial||!groups.has(id))return;if(!(record?.archive instanceof Blob))throw Error();const next=new zip.ZipReader(new zip.BlobReader(record.archive),{filenameEncoding:'utf-8'});const list=await next.getEntries();if(token!==serial||!groups.has(id)){await next.close();return;}if(reader)reader.close().catch(()=>{});reader=next;$('title').textContent='';$('subtitle').textContent='Select a track to see its subtitles.';entries=list;password=record.password||'';activeId=id;savedId=g.saved?id:null;g.archive=record.archive;$('file-name').textContent=g.name;if(record.password!==undefined){build();if(!g.saved&&record.password==='')void remember('',token);const i=tracks.findIndex(t=>t.e.filename===g.progress?.path);if(restore&&i>=0)await play(i,g.progress.position||0);}else{$('unlock').hidden=selectedId!==id;status('');drawGroups();}}catch{if(token===serial)status('Could not open this ZIP. It may be damaged or unavailable.');}}
async function loadGroupIndex(g){
 if(g.loading||g.tracks)return;
 g.loading=true;delete g.error;drawGroups();
 let indexReader;
 try{
  const record=g.archive&&g.password!==undefined?g:await storage((st,done)=>{const r=st.get('zip:'+g.id);r.onsuccess=()=>done(r.result);});
  if(!(record?.archive instanceof Blob)||record.password===undefined)return;
  indexReader=new zip.ZipReader(new zip.BlobReader(record.archive),{filenameEncoding:'utf-8'});
  g.tracks=indexTracks(await indexReader.getEntries());
  drawGroups();
 }catch{g.error='Could not load this ZIP playlist. Select the ZIP again to retry.';}
 finally{g.loading=false;drawGroups();if(indexReader)await indexReader.close().catch(()=>{});}
}
async function deleteGroup(g) {
 if (g.deleting) return;
 g.deleting=true;
 try {
  if (g.saved||g.saving) await storage(st=>{
   st.delete('zip:'+g.id);
   st.delete('meta:'+g.id);
   const recent=st.get('recent');
   recent.onsuccess=()=>{if(recent.result===g.id)st.delete('recent');};
  });
  groups.delete(g.id);
  if (g.id===activeId||(!activeId&&g.id===selectedId)) {
   ++serial;
   activeId=null;
   savedId=null;
   current=-1;
   entries=[];
   tracks=[];
   password='';
   cues=[];
   plain='';
   release();
   if(reader)reader.close().catch(()=>{});
   reader=null;
   $('file').value='';
   $('file-name').textContent='No file chosen';
   $('password').value='';
   $('unlock').hidden=true;
   $('resume').hidden=true;
   $('title').textContent='';
   $('subtitle').textContent='Select a track to see its subtitles.';
  }
  if (selectedId===g.id) selectLibrary(activeId||groups.keys().next().value);
  else drawGroups();
  status('ZIP deleted from Library.');
 } catch {
  status('Could not delete this ZIP. Browser storage is unavailable.');
 } finally {
  g.deleting=false;
 }
}

const zipList = $('zip-list');
const zipMenu = $('zip-menu');
const deleteZip = $('delete-zip');
let menuZipId = null;
let longPress;
let suppressedZipClick;

function closeZipMenu(restoreFocus=false) {
 if (restoreFocus) zipList.querySelector(`[data-zip-id="${menuZipId}"]`)?.focus();
 zipMenu.hidden=true;
 menuZipId=null;
}

function openZipMenu(button,x,y) {
 const id=button.dataset.zipId;
 if (!groups.has(id)) return;
 menuZipId=id;
 zipMenu.hidden=false;
 const {width,height}=zipMenu.getBoundingClientRect();
 zipMenu.style.left=Math.max(8,Math.min(x,innerWidth-width-8))+'px';
 zipMenu.style.top=Math.max(8,Math.min(y,innerHeight-height-8))+'px';
 deleteZip.focus({preventScroll:true});
}

function cancelLongPress() {
 clearTimeout(longPress?.timer);
 longPress=null;
}

zipList.addEventListener('pointerdown',event=>{
 if (event.pointerType==='mouse'||!event.isPrimary) return;
 const button=event.target.closest('[data-zip-id]');
 if (!button) return;
 cancelLongPress();
 const {clientX:x,clientY:y,pointerId}=event;
 longPress={x,y,pointerId,timer:setTimeout(()=>{
  if (!button.isConnected) return;
  const rect=button.getBoundingClientRect();
  suppressedZipClick=button.dataset.zipId;
  openZipMenu(button,rect.left,rect.bottom+4);
 },550)};
});

zipList.addEventListener('pointermove',event=>{
 if (longPress?.pointerId!==event.pointerId) return;
 if (Math.hypot(event.clientX-longPress.x,event.clientY-longPress.y)>10)cancelLongPress();
});
for (const type of ['pointerup','pointercancel']) {
 document.addEventListener(type,event=>{
  if(longPress?.pointerId===event.pointerId)cancelLongPress();
 },true);
}

zipList.addEventListener('contextmenu',event=>{
 const button=event.target.closest('[data-zip-id]');
 if(!button)return;
 event.preventDefault();
 if(longPress||event.pointerType==='touch')suppressedZipClick=button.dataset.zipId;
 cancelLongPress();
 const rect=button.getBoundingClientRect();
 openZipMenu(button,event.clientX||rect.left,event.clientY||rect.bottom+4);
});

zipList.addEventListener('keydown',event=>{
 const button=event.target.closest('[data-zip-id]');
 if(!button||!(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'))return;
 event.preventDefault();
 const rect=button.getBoundingClientRect();
 openZipMenu(button,rect.left,rect.bottom+4);
});

zipList.addEventListener('click',event=>{
 const button=event.target.closest('[data-zip-id]');
 if(!button||button.dataset.zipId!==suppressedZipClick)return;
 event.preventDefault();
 event.stopImmediatePropagation();
 suppressedZipClick=null;
},true);

document.addEventListener('pointerdown',event=>{
 suppressedZipClick=null;
 if(!zipMenu.hidden&&!zipMenu.contains(event.target))closeZipMenu();
},true);
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!zipMenu.hidden){event.preventDefault();closeZipMenu(true);}
});
deleteZip.onclick=async()=>{
 const group=groups.get(menuZipId);
 closeZipMenu(true);
 if(group)await deleteGroup(group);
 if(document.activeElement===document.body){
  (zipList.querySelector('button')||$('file')).focus({preventScroll:true});
 }
};

const status=s=>$('status').textContent=s;
const newArchiveId=()=>crypto.getRandomValues(new Uint32Array(4)).join('-');

let preparedAudio=null;
let audioIndex=-1;
function clearPreparedAudio(){preparedAudio?.controller.abort();preparedAudio=null;}
function release(){
 blockedPlaybackToken=null;
 stopBackgroundQueue();
 clearPreparedAudio();
 audioIndex=-1;
 cancelGap();
 clearMedia();
 audio.pause();
 audio.removeAttribute('src');
 audio.load();
 if(url)URL.revokeObjectURL(url);
 url=null;
}
$('file').onchange=async()=>{
 const file=$('file').files[0];
 $('file-name').textContent=file?.name||'No file chosen';
 if(!file)return;$('folder-status').textContent='';saveProgress();const id=newArchiveId();groups.set(id,{id,name:file.name,archive:file,saved:false});selectedId=id;await activate(id);};
const folderInput = $('folder');
let folderScan = 0;
$('folder-picker').hidden = !('webkitdirectory' in folderInput);

folderInput.onchange = async () => {
 const files = Array.from(folderInput.files)
  .filter(file => /\.zip$/i.test(file.name))
  .sort((a,b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name,undefined,{numeric:true}));
 folderInput.value = '';
 const scan = ++folderScan;
 const output = $('folder-status');
 output.textContent = 'Scanning folder…';
 const matches = [];
 for (const file of files) {
  if (scan !== folderScan) return;
  let zipReader;
  try {
   zipReader = new zip.ZipReader(new zip.BlobReader(file),{filenameEncoding:'utf-8'});
   const list = await zipReader.getEntries();
   if (list.some(entry => isAudioEntry(entry) && entry.uncompressedSize <= 200*1024*1024)) {
    const name = file.webkitRelativePath || file.name;
    const encrypted = list.some(entry => !entry.directory && entry.encrypted);
    matches.push({id:newArchiveId(),name,archive:file,saved:false,password:encrypted?undefined:''});
   }
  } catch {
   // An unreadable ZIP should not prevent the other files from being scanned.
  } finally {
   if (zipReader) await zipReader.close().catch(()=>{});
  }
 }
 if (scan !== folderScan) return;
 for (const group of matches) groups.set(group.id,group);
 output.textContent = matches.length
  ? `Added ${matches.length} ${matches.length===1?'ZIP':'ZIPs'} from folder.`
  : 'No ZIPs with supported audio found.';
 if (matches.length && !groups.has(selectedId)) selectLibrary(matches[0].id);
 else drawGroups();
};

function stem(s){return s.replace(/\.[^.]+$/,'');}
const isAudioEntry = e=>!e.directory&&/\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(e.filename);
function indexTracks(entries){return entries.filter(isAudioEntry).map(e=>{const p=e.filename.split('/');const i=p.findIndex(x=>/^(Stories|Radio)$/i.test(x));return {e,key:i>0?p[i-1]+' / '+p[i]:'Other',name:p.slice(i>=0?i+1:0).join('/')};}).sort((a,b)=>(a.key+'/'+a.name).localeCompare(b.key+'/'+b.name,undefined,{numeric:true}));}
function build(){tracks=indexTracks(entries);const g=groups.get(activeId);if(g)g.tracks=tracks;drawGroups();status(tracks.length?'':'No supported audio files found.');}
$('unlock').onsubmit=async ev=>{ev.preventDefault();const token=++serial;const p=$('password').value;$('password').value='';status('Checking the password…');try{const e=entries.find(e=>!e.directory&&e.encrypted)||entries.find(e=>!e.directory);if(e){if(e.uncompressedSize>200*1024*1024)throw Error();await e.getData(new zip.BlobWriter(),{password:p,checkSignature:true});}if(token!==serial)return;password=p;const group=groups.get(activeId);if(group)group.password=p;$('unlock').hidden=true;build();
await remember(p,token);}catch{if(token!==serial)return;status('Incorrect password, or the ZIP is unsupported or damaged. Try again.');$('password').focus();}};
function time(s){return s.trim().replace(',','.').split(':').reduce((n,v)=>n*60+Number(v),0);}
function readTrackAudio(track,secret,signal){
 if(track.e.uncompressedSize>200*1024*1024)throw Error('The track exceeds 200 MB.');
 return track.e.getData(new zip.BlobWriter(),{password:secret,checkSignature:true,signal});
}
function prepareNextAudio(){
 clearPreparedAudio();
 const next=tracks[current+1];
 if(!next||next.key!==tracks[current]?.key||!(next.e.uncompressedSize<=8*1024*1024))return;
 const secret=password;
 const controller=new AbortController();
 const prepared={track:next,controller,ready:null,blob:null};
 preparedAudio=prepared;
 prepared.blob=Promise.resolve().then(()=>readTrackAudio(next,secret,controller.signal)).then(blob=>{
  if(preparedAudio===prepared&&!controller.signal.aborted)prepared.ready=blob;
  return controller.signal.aborted?null:blob;
 }).catch(()=>null);
}
async function play(i,position=0,continuing=false,pausedStatus=''){
 const track=tracks[i];
 const prepared=preparedAudio?.track===track?preparedAudio:null;
 const prefetched=prepared?.blob;
 const ready=prepared?.ready;
 const secret=password;
 completedPlays=0;
 saveProgress();
 stopBackgroundQueue();
 $('resume').hidden=true;
 const token=++serial;
 if(prepared)preparedAudio=null;
 if(continuing){clearPreparedAudio();cancelGap();}else release();
 current=i;
revealCurrentTrack();
 cues=[];plain='';$('subtitle').textContent='Loading subtitles…';$('title').textContent=track.name;
 status('Decrypting audio…');
 let blob;
 // A ready successor must reach audio.play() in the ended event task.
 try {blob=ready||(prefetched?await prefetched:null)||await readTrackAudio(track,secret);}
 catch(e){
  if(token!==serial)return;
  release();
  $('subtitle').textContent='Subtitles unavailable because the audio could not be read.';
  status('Could not read the track: '+e.message);
  return;
 }
 if(token!==serial)return;
 const previousUrl=url;
 url=URL.createObjectURL(blob);
 audio.onloadedmetadata=()=>{if(position>0&&Number.isFinite(audio.duration))audio.currentTime=Math.min(position,audio.duration);};
 audio.src=url;
 audioIndex=i;
 if(previousUrl)URL.revokeObjectURL(previousUrl);
 setMedia(track);
 if(pausedStatus)status(pausedStatus);
 const playback=pausedStatus?null:resumePlayback();
 prepareNextAudio();
 try {
  const sub=entries.find(e=>stem(e.filename)===stem(track.e.filename)&&/\.(vtt|srt|txt)$/i.test(e.filename));
  if(sub){
   if(sub.uncompressedSize>2*1024*1024)throw Error('The subtitle file exceeds 2 MB.');
   const text=await sub.getData(new zip.TextWriter(),{password:secret,checkSignature:true});
   if(token!==serial)return;
   if(/\.txt$/i.test(sub.filename))plain=text;
   else for(const block of text.replace(/\r/g,'').split(/\n\s*\n/)){
    const lines=block.split('\n'),n=lines.findIndex(l=>l.includes('-->'));
    if(n>=0){const [a,b]=lines[n].split('-->');cues.push({a:time(a),b:time(b.trim().split(/\s/)[0]),text:lines.slice(n+1).join('\n')});}
   }
  }else plain='No matching subtitle file in this track folder.';
 } catch {
  if(token!==serial)return;
  plain='Could not read subtitles for this track.';
 }
 render();
 await playback;
}
function render(){$('subtitle').textContent=plain||cues.filter(c=>audio.currentTime>=c.a&&audio.currentTime<c.b).map(c=>c.text).join('\n')||'No subtitles at this position';}
audio.onpause=()=>{
 if(!audio.ended&&audio.getAttribute('src'))status('Paused');
};
audio.onplaying=()=>{
 if(gapWait)cancelGap();
 blockedPlaybackToken=null;
 $('resume').hidden=true;
 status('Playing');
};audio.ontimeupdate=render;audio.onseeked=render;audio.onended=naturalEnd;audio.onerror=()=>status('This browser cannot play this audio format. Try MP3 or WAV.');$('back').onclick=()=>audio.currentTime=Math.max(0,audio.currentTime-5);$('forward').onclick=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+5);};$('toggle').onclick=()=>setSubtitlesVisible($('subtitle').hidden);
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(error=>console.warn('Offline setup failed:',error));

function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open('personal-zip',1);r.onupgradeneeded=()=>r.result.createObjectStore('library');r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);});}
// Transactions serialize writes; epochs prevent pending restores/imports from reviving forgotten data.
let writes=Promise.resolve();
function storage(action){const work=writes.catch(()=>{}).then(async()=>{const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('library','readwrite'),store=tx.objectStore('library');let result;action(store,v=>result=v);tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}});writes=work;return work;}
async function remember(p,token){
 const g=groups.get(activeId);
 if(!g||g.deleting)return;
 g.password=p;
 g.saving=true;
 try {
  await storage(st=>{st.put({archive:g.archive,password:p},'zip:'+g.id);st.put({id:g.id,name:g.name,progress:g.progress},'meta:'+g.id);});
  g.saved=true;
  if(activeId===g.id)savedId=g.id;
  drawGroups();
 } catch {
  if(!g.deleting&&token===serial)status('Could not save this ZIP. Browser storage may be unavailable or full. Session playback is still available.');
 } finally {
  g.saving=false;
 }
}
function saveProgress(){
 const cursor=backgroundCursor();
 if(!cursor&&(!audio.getAttribute('src')||audioIndex!==current))return;
 const g=groups.get(activeId);
 const track=tracks[cursor?.index??current];
 if(!g||g.deleting||!track)return;
 g.progress={path:track.e.filename,position:cursor?.position??audio.currentTime};
 if(!g.saved)return;
 const meta={id:g.id,name:g.name,progress:{...g.progress}};
 storage(st=>{st.put(meta,'meta:'+g.id);st.put(g.id,'recent');}).catch(()=>status('Could not save playback progress. Browser storage is unavailable.'));
}
async function resumePlayback(){
 const token=serial;
 try{await audio.play();}
 catch(error){
  if(token!==serial||error.name==='AbortError'||audio.error)return;
  if(error.name==='NotAllowedError')blockedPlaybackToken=token;
  $('resume').hidden=false;
  status('Select Resume playback to continue.');
 }
}
$('resume').onclick=resumePlayback;
for(const event of ['pause','seeked'])audio.addEventListener(event,saveProgress);
audio.addEventListener('timeupdate',()=>{if(Date.now()-lastSave>5000){lastSave=Date.now();saveProgress();}});
addEventListener('pagehide',saveProgress);document.addEventListener('visibilitychange',saveProgress);
try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch{}
// Optional APIs are isolated: one unsupported action must not disable the others.
function clearMedia(){try{if(navigator.mediaSession){navigator.mediaSession.metadata=null;navigator.mediaSession.playbackState='none';if(typeof navigator.mediaSession.setPositionState==='function')navigator.mediaSession.setPositionState();}}catch{}}
function setMedia(t){try{if(navigator.mediaSession&&typeof MediaMetadata==='function')navigator.mediaSession.metadata=new MediaMetadata({title:t.name,artist:'Media Player',album:t.key,artwork:[{src:new URL('./icon.svg',location.href).href,type:'image/svg+xml',sizes:'any'}]});}catch{}}
function playbackState(){
 if(backgroundQueue)return 'playing';
 if(gapWait)return gapWait.paused?'paused':'playing';
 if(!audio.getAttribute('src'))return 'none';
 if(!audio.ended)return audio.paused?'paused':'playing';
 // The final pause and timeupdate precede the ended event.
 const continuing=audioIndex!==current||completedPlays+1<playsPerTrack||tracks[current+1]?.key===tracks[current]?.key;
 return continuing?'playing':'none';
}
function syncMedia(){
 try{
  const session=navigator.mediaSession;
  if(!session)return;
  session.playbackState=playbackState();
  if(!session.setPositionState)return;
  if(audio.ended||!Number.isFinite(audio.duration)||audio.duration<=0)session.setPositionState();
  else session.setPositionState({duration:audio.duration,playbackRate:audio.playbackRate,position:Math.min(audio.duration,Math.max(0,audio.currentTime))});
 }catch{}
}
function mediaSeek(position){
 if(!Number.isFinite(position))return;
 if(backgroundQueue){
  returnToPlayer(false,Math.max(0,position));
 }else if(audio.getAttribute('src')&&Number.isFinite(audio.duration)){
  audio.currentTime=Math.max(0,Math.min(audio.duration,position));
  syncMedia();
 }
}
const mediaActions={
 play(){
  if(backgroundQueue)return;
  if(gapWait){if(gapWait.paused)toggleGap();return;}
  if(audio.getAttribute('src')){setMedia(tracks[current]);void resumePlayback();}
 },
 pause(){
  if(backgroundQueue){returnToPlayer(true);return;}
  if(gapWait&&!gapWait.paused)toggleGap();
  audio.pause();
 },
 stop(){saveProgress();++serial;release();},
 seekto:d=>mediaSeek(d.seekTime),
 seekbackward:d=>mediaSeek((backgroundCursor()?.position??audio.currentTime)-(d.seekOffset||5)),
 seekforward:d=>mediaSeek((backgroundCursor()?.position??audio.currentTime)+(d.seekOffset||5))
};
for(const [action,handler] of Object.entries(mediaActions)){
 try{if(typeof navigator.mediaSession?.setActionHandler==='function')navigator.mediaSession.setActionHandler(action,handler);}catch{}
}
for(const event of ['play','playing','pause','ended','loadedmetadata','durationchange','seeked','ratechange','timeupdate'])audio.addEventListener(event,syncMedia);

(async()=>{const token=serial;try{const records=await storage((st,done)=>{const result=[];const r=st.openKeyCursor();r.onsuccess=()=>{const c=r.result;if(c){const key=String(c.key);if(key.startsWith('meta:')||key==='recent'||key==='saved'){const get=st.get(c.key);get.onsuccess=()=>{if(key.startsWith('meta:'))result.push(get.result);if(key==='recent')result.recent=get.result;if(key==='saved')result.legacy=get.result;c.continue();};}else c.continue();}else done(result);};});if(records.legacy){const r=records.legacy;const id=r.id||newArchiveId();if(r.archive instanceof Blob&&typeof r.password==='string'){const meta={id,name:r.archive.name||'Saved ZIP',progress:r.progress};await storage(st=>{st.put({archive:r.archive,password:r.password},'zip:'+id);st.put(meta,'meta:'+id);st.put(id,'recent');st.delete('saved');});records.push(meta);records.recent=id;}}for(const r of records){if(r&&typeof r.id==='string'&&typeof r.name==='string')groups.set(r.id,{...r,saved:true});}if(token!==serial)return;selectedId=records.recent||groups.keys().next().value;drawGroups();if(groups.has(records.recent))await activate(records.recent);}catch{status('Could not load remembered ZIPs. You can still import a ZIP.');}})();

let gapSeconds=0,playsPerTrack=1,completedPlays=0,gapWait=null;
const queueEndStatus='End of the queue for this language and category.';
const waitingStatus='Waiting between tracks…';
// A single audio clock can play a few short clips ahead of the main thread.
// Keep the native element for foreground controls and for longer media.
let backgroundQueue=null;
function backgroundCursor(){
 const queue=backgroundQueue;
 if(!queue)return null;
 const now=queue.context.currentTime;
 const clip=queue.clips.find(item=>item.end>now);
 if(clip)return {index:clip.index,position:Math.max(0,now-clip.start),delay:Math.max(0,clip.start-now)};
 if(tracks[queue.next]?.key===queue.key)return {index:queue.next,position:0,delay:Math.max(0,queue.start-now)};
 return {index:queue.next-1,position:queue.lastDuration,finished:true};
}
function stopBackgroundQueue(){
 const queue=backgroundQueue;
 if(!queue)return;
 backgroundQueue=null;
 queue.controller.abort();
 queue.context.onstatechange=null;
 for(const clip of queue.clips){
  clip.source.onended=null;
  clip.source.stop();
 }
 queue.context.close().catch(()=>{});
}
function returnToPlayer(paused=false,seek){
 const cursor=backgroundCursor();
 if(!cursor)return;
 saveProgress();
 stopBackgroundQueue();
 // The native element still points to the track that finished before handoff.
 audioIndex=-1;
 if(!paused&&seek===undefined&&cursor.delay>0){
  // Load the correct native controls while waiting out the remaining gap.
  void play(cursor.index,0,true,waitingStatus);
  beginGap(cursor.index,cursor.delay*1000);
  return;
 }
 const pausedStatus=cursor.finished?queueEndStatus:paused?'Paused':'';
 void play(cursor.index,seek??cursor.position,true,pausedStatus);
}
const maxClipBytes=256*1024;
const maxClipSeconds=8;
async function fillBackgroundQueue(queue){
 if(queue.loading)return;
 queue.loading=true;
 while(backgroundQueue===queue&&!queue.draining&&queue.clips.length<6&&queue.start-queue.context.currentTime<15){
  const index=queue.next;
  const track=tracks[index];
  if(track?.key!==queue.key||track.e.uncompressedSize>maxClipBytes)break;
  try{
   const prepared=preparedAudio?.track===track?preparedAudio:null;
   const blob=prepared?await prepared.blob:await readTrackAudio(track,password,queue.controller.signal);
   if(backgroundQueue!==queue)break;
   if(!blob){queue.draining=true;break;}
   const buffer=await queue.context.decodeAudioData(await blob.arrayBuffer());
   if(backgroundQueue!==queue)break;
   if(queue.context.state!=='running'||buffer.duration>maxClipSeconds||buffer.numberOfChannels>2){
    queue.draining=true;
    break;
   }
   const source=queue.context.createBufferSource();
   source.buffer=buffer;
   source.connect(queue.gain);
   const start=Math.max(queue.start,queue.context.currentTime);
   const end=start+buffer.duration;
   source.onended=()=>{
    if(backgroundQueue!==queue)return;
    queue.clips.shift();
    saveProgress();
    const cursor=backgroundCursor();
    if(!cursor.finished)setMedia(tracks[cursor.index]);
    void fillBackgroundQueue(queue);
   };
   source.start(start);
   queue.clips.push({source,index,start,end});
   queue.lastDuration=buffer.duration;
   queue.start=end+gapSeconds;
   queue.next++;
  }catch{queue.draining=true;} // Let the native player handle this clip once.
 }
 queue.loading=false;
 if(backgroundQueue===queue&&!queue.clips.length)returnToPlayer();
}
function startBackgroundQueue(next,delay){
 const waitingForLoadedTrack=gapWait?.next===audioIndex;
 if(!document.hidden||!window.AudioContext||(!audio.ended&&!waitingForLoadedTrack)||audio.duration>maxClipSeconds||
    audio.playbackRate!==1||playsPerTrack!==1||gapSeconds>10||
    !tracks[next]||tracks[next].e.uncompressedSize>maxClipBytes)return false;
 let context;
 try{
  context=new AudioContext();
  const gain=context.createGain();
  gain.gain.value=audio.muted?0:audio.volume;
  gain.connect(context.destination);
  const queue={context,gain,next,key:tracks[next].key,start:context.currentTime+delay,
   clips:[],controller:new AbortController()};
  backgroundQueue=queue;
  context.onstatechange=()=>{
   if(backgroundQueue===queue&&context.state!=='running')returnToPlayer();
  };
  setMedia(tracks[next]);
  void fillBackgroundQueue(queue);
  return true;
 }catch{
  context?.close().catch(()=>{});
  backgroundQueue=null;
  return false;
 }
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden){
  if(backgroundQueue)returnToPlayer();
 }else if(gapWait&&!gapWait.paused){
  const remaining=Math.max(0,gapWait.deadline-performance.now());
  if(startBackgroundQueue(gapWait.next,remaining/1000))cancelGap();
 }
});
function cancelGap(){
 if(gapWait)clearTimeout(gapWait.timer);
 gapWait=null;
 $('gap-control').hidden=true;
}
function beginGap(next,remaining){
 gapWait={id:activeId,serial,next,remaining};
 $('gap-control').hidden=false;
 status(waitingStatus);
 scheduleGap();
}
function scheduleGap(){
 const wait=gapWait;
 wait.deadline=performance.now()+wait.remaining;
 wait.paused=false;
 $('gap-control').textContent='Pause waiting';
 const advance=()=>{
  if(gapWait!==wait||wait.paused||wait.serial!==serial||wait.id!==activeId)return;
  const remaining=wait.deadline-performance.now();
  if(remaining>1){
   wait.timer=setTimeout(advance,Math.min(Math.ceil(remaining),2147483647));
   return;
  }
  cancelGap();
  if(audioIndex===wait.next)void resumePlayback();
  else void play(wait.next,0,true);
 };
 wait.timer=setTimeout(advance,Math.min(Math.ceil(wait.remaining),2147483647));
 syncMedia();
}
function toggleGap(){
 if(!gapWait)return;
 if(gapWait.paused){
  scheduleGap();
  status(waitingStatus);
 }else{
  clearTimeout(gapWait.timer);
  gapWait.remaining=Math.max(0,gapWait.deadline-performance.now());
  gapWait.paused=true;
  $('gap-control').textContent='Resume waiting';
  status('Track gap paused.');
  syncMedia();
 }
}
$('gap-control').onclick=toggleGap;
function readSettings(){try{const v=JSON.parse(localStorage.getItem('play-settings')||'{}');if(Number.isFinite(v.gap)&&v.gap>=0)gapSeconds=v.gap;if(Number.isSafeInteger(v.plays)&&v.plays>0)playsPerTrack=v.plays;}catch{$('settings-status').textContent='Settings could not be restored.';}$('track-gap').value=gapSeconds;$('track-plays').value=playsPerTrack;}
for(const id of ['track-gap','track-plays'])$(id).onchange=()=>{const gap=Number($('track-gap').value),plays=Number($('track-plays').value);if(!$('track-gap').value||!$('track-plays').value||!Number.isFinite(gap)||gap<0||!Number.isSafeInteger(plays)||plays<1){$('settings-status').textContent='Enter non-negative finite seconds and a positive whole number of plays.';return;}gapSeconds=gap;playsPerTrack=plays;try{localStorage.setItem('play-settings',JSON.stringify({gap,plays}));$('settings-status').textContent='Playback settings saved.';}catch{$('settings-status').textContent='Settings apply this session but could not be saved.';}};
readSettings();
function naturalEnd(){
 if(!audio.ended||!audio.getAttribute('src')||gapWait)return;
 completedPlays++;
 if(completedPlays<playsPerTrack){
  audio.currentTime=0;
  render();
  void resumePlayback();
  return;
 }
 if(tracks[current+1]?.key!==tracks[current]?.key){
  status(queueEndStatus);
  return;
 }
 if(startBackgroundQueue(current+1,gapSeconds))return;
 if(gapSeconds===0)void play(current+1,0,true);
 else beginGap(current+1,gapSeconds*1000);
}
