(() => {
'use strict';
const $=id=>document.getElementById(id);
const KEY='officeflow_workspace_v1', DB='officeflow_attachments_v1', STORE='files';
const stages={tasks:['todo','done'],articles:['topic','doing','done']};
const labels={todo:'To do',done:'Done',topic:'Topic',doing:'Doing',tasks:'Tasks',articles:'Articles',research:'Research / Competitors',audits:'Audit',strategies:'Strategy'};
const collections=['tasks','articles','research','audits','strategies'], libraries=['research','audits','strategies'];
const auditStatuses=['open','investigating','resolved'], strategyStatuses=['idea','planned','in-progress','implemented'];
const uid=()=>crypto.randomUUID?.()??Date.now().toString(36)+Math.random().toString(36).slice(2);
const now=()=>new Date().toISOString();
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const human=x=>String(x??'').replaceAll('-',' ').replace(/^./,c=>c.toUpperCase());
const date=x=>{if(!x)return '';const d=new Date(String(x).slice(0,10)+'T00:00:00');return Number.isNaN(+d)?'':d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})};
const url=x=>{try{const u=new URL(x);return ['http:','https:'].includes(u.protocol)?u.href:''}catch{return ''}};
const valid=(x,choices,fallback)=>choices.includes(x)?x:fallback;
const text=x=>typeof x==='string'?x:String(x??'');
function normalize(input) {
 if(!input||!Array.isArray(input.projects))throw Error('Invalid OfficeFlow backup');
 const projects=input.projects.filter(p=>p&&typeof p==='object').map(p=>{
  const result={id:text(p.id)||uid(),name:text(p.name)||'Untitled project',description:text(p.description),createdAt:text(p.createdAt)||now()};
  for(const c of collections)result[c]=(Array.isArray(p[c])?p[c]:[]).filter(i=>i&&typeof i==='object').map(i=>{
   const base={id:text(i.id)||uid(),title:text(i.title)||'Untitled',createdAt:text(i.createdAt)||now(),updatedAt:text(i.updatedAt)||now(),url:text(i.url),notes:text(i.notes)};
   if(c==='tasks')return {...base,description:text(i.description),done:i.done===true,priority:valid(i.priority,['low','medium','high'],'medium'),dueDate:text(i.dueDate),completedAt:text(i.completedAt)};
   if(c==='articles')return {...base,status:valid(i.status,stages.articles,'topic'),previousWorkflowStage:text(i.previousWorkflowStage)};
   base.attachments=(Array.isArray(i.attachments)?i.attachments:[]).filter(f=>f&&typeof f==='object'&&f.id).map(f=>({id:text(f.id),name:text(f.name)||'attachment',type:text(f.type)||'application/octet-stream',size:Math.max(0,Number(f.size)||0)}));
   if(c==='audits')return {...base,type:text(i.type)||'Other',severity:valid(i.severity,['low','medium','high','critical'],'medium'),status:valid(i.status,auditStatuses,'open')};
   if(c==='strategies')return {...base,category:text(i.category)||'Other',status:valid(i.status,strategyStatuses,'idea')};
   return base;
  });
  for(const b of (Array.isArray(p.blogs)?p.blogs:[]))if(b&&typeof b==='object'&&!result.articles.some(a=>a.id===b.id))result.articles.push({id:text(b.id)||uid(),title:text(b.title)||'Untitled article',notes:text(b.notes),url:text(b.url),status:b.status==='pending'?'topic':b.status==='live'?'done':'doing',previousWorkflowStage:text(b.status),createdAt:text(b.createdAt)||now(),updatedAt:text(b.updatedAt)||now()});
  return result;
 });
 return {version:3,projects,activeProjectId:input.activeProjectId??null};
}
let state={version:3,projects:[],activeProjectId:null}, storageError=false;
try{const old=localStorage.getItem(KEY);if(old)state=normalize(JSON.parse(old))}catch(e){storageError=true;console.error(e)}
let projectId=null,tab='tasks',query='',auditFilter='all',edit=null,drag=null,timer,dbPromise;
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(timer);timer=setTimeout(()=>$('toast').classList.remove('show'),3500)}
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));$('save-label').innerHTML='<i></i> Saved locally';return true}catch(e){$('save-label').textContent='Not saved';toast('Browser storage is unavailable or full. Export a backup.');console.error(e);return false}}
function project(){return state.projects.find(p=>p.id===projectId)}
function openProject(id){projectId=id;state.activeProjectId=id;tab='tasks';query='';auditFilter='all';save();render();$('sidebar').classList.remove('open')}
function home(){projectId=null;query='';render();$('sidebar').classList.remove('open')}
function stat(title,n){return '<div class="stat"><span>'+esc(title)+'</span><strong>'+n+'</strong></div>'}
function statsFor(items){const task=items.flatMap(p=>p.tasks);return '<div class="stats">'+stat('Open tasks',task.filter(t=>!t.done).length)+stat('Completed tasks',task.filter(t=>t.done).length)+stat('Articles',items.reduce((n,p)=>n+p.articles.length,0))+stat('Research',items.reduce((n,p)=>n+p.research.length,0))+stat('Open audit issues',items.reduce((n,p)=>n+p.audits.filter(a=>a.status!=='resolved').length,0))+stat('Strategies',items.reduce((n,p)=>n+p.strategies.length,0))+'</div>'}
function searchBox(placeholder){return '<label class="search"><span>⌕</span><input id="search" type="search" placeholder="'+esc(placeholder)+'" value="'+esc(query)+'" aria-label="'+esc(placeholder)+'"></label>'}
function render(){
 const p=project();if(!p)projectId=null;
 $('project-count').textContent=state.projects.length;
 $('home').classList.toggle('active',!p);
 $('projects').innerHTML=state.projects.map(x=>'<button class="project-link '+(p?.id===x.id?'active':'')+'" data-open="'+esc(x.id)+'"><span class="folder">'+esc(x.name[0].toUpperCase())+'</span><span class="project-name">'+esc(x.name)+'</span><small>'+x.tasks.filter(t=>!t.done).length+'</small></button>').join('')||'<p class="subtle" style="padding:0 8px">No projects yet.</p>';
 $('crumb-current').textContent=p?.name||'All projects';
 if(!p){
  if(!state.projects.length){$('content').innerHTML='<section class="empty-home"><div><div class="hero-icon">▦</div><h1>Keep every project moving.</h1><p>Create a project to manage your tasks, articles, research, audits and strategies in one workspace.</p><button class="button primary" data-create="project">＋ Create your first project</button></div></section>';return}
  $('content').innerHTML='<div class="page-heading"><div><div class="eyebrow">Workspace</div><h1>Your projects</h1><p>Manage office work across all your projects.</p></div><button class="button primary" data-create="project">＋ New project</button></div>'+statsFor(state.projects)+'<div class="toolbar">'+searchBox('Search projects...')+'<span class="subtle" id="results-count"></span></div><div class="project-grid" id="results"></div>';renderResults();return;
 }
 $('content').innerHTML='<div class="page-heading"><div class="heading-group"><div class="hero-icon">▦</div><div><div class="eyebrow">Project workspace</div><h1>'+esc(p.name)+'</h1><p>'+esc(p.description||'Manage your project work.')+'</p></div></div><div class="heading-actions"><button class="button secondary" data-edit="project" data-id="'+esc(p.id)+'">✎ Edit</button></div></div>'+statsFor([p])+'<nav class="tabs" aria-label="Project sections">'+collections.map(c=>'<button class="tab '+(c===tab?'active':'')+'" data-tab="'+c+'" aria-current="'+(c===tab?'page':'false')+'">'+labels[c]+' <small>'+p[c].length+'</small></button>').join('')+'</nav><div id="panel"></div>';
 renderPanel(p);
}
function renderResults(){
 const r=$('results');if(!r)return;
 if(!project()){
 const items=state.projects.filter(p=>(p.name+' '+p.description).toLowerCase().includes(query.toLowerCase()));
 $('results-count').textContent=items.length+' project'+(items.length===1?'':'s');
 r.innerHTML=items.map((p,i)=>{let done=p.tasks.filter(t=>t.done).length,percent=p.tasks.length?Math.round(done/p.tasks.length*100):0;return '<article class="project-card" tabindex="0" role="button" data-open="'+esc(p.id)+'" style="--project-color:'+['#8069d7','#4597c8','#399e7b','#cd8946','#a46bc1'][i%5]+'"><div class="card-top"><span class="folder-large">'+esc(p.name[0].toUpperCase())+'</span><span class="arrow">↗</span></div><h3>'+esc(p.name)+'</h3><p>'+esc(p.description||'Project workspace')+'</p><div class="metrics"><span>'+ (p.tasks.length-done)+' open tasks</span><span>'+p.articles.length+' articles</span><span>'+p.research.length+' research</span><span>'+p.audits.length+' audits</span><span>'+p.strategies.length+' strategies</span></div><div class="progress"><div class="progress-label"><span>Task progress</span><b>'+percent+'%</b></div><div class="track"><i style="width:'+percent+'%"></i></div></div></article>'}).join('')||'<p class="empty">No matching projects.</p>';return;
 }
 const p=project(), items=p[tab].filter(i=>[i.title,i.notes,i.url,i.category,i.type,i.status,...(i.attachments||[]).map(f=>f.name)].join(' ').toLowerCase().includes(query.toLowerCase())&&(tab!=='audits'||auditFilter==='all'||i.status===auditFilter));
 r.innerHTML=items.map(i=>libraryCard(i,tab)).join('')||'<p class="empty">No '+(query?'matching entries':'entries yet. Add your first entry')+'.</p>';
}
function renderPanel(p){
 const description={tasks:'Drag a task between To do and Done, or use the checkbox.',articles:'Move ideas from Topic to Doing to Done.',research:'Collect competitor links, observations and files.',audits:'Record project issues and track their resolution.',strategies:'Save your plans, growth ideas and implementation documents.'};
 const add={tasks:'Add task',articles:'Add article',research:'Add entry',audits:'Log issue',strategies:'Add strategy'};
 $('panel').innerHTML='<div class="panel-head"><div><h2>'+labels[tab]+'</h2><p>'+description[tab]+'</p></div><button class="button primary" data-create="'+tab+'">＋ '+add[tab]+'</button></div>';
 if(stages[tab]){
  $('panel').insertAdjacentHTML('beforeend','<div class="board" style="--columns:'+stages[tab].length+'">'+stages[tab].map(status=>{const items=p[tab].filter(i=>(tab==='tasks'?(i.done?'done':'todo'):i.status)===status);return '<section class="column" data-status="'+status+'"><div class="col-head"><span><i class="dot"></i>'+labels[status]+'</span><b class="count">'+items.length+'</b></div>'+ (items.map(i=>boardCard(i,tab)).join('')||'<div class="empty">Drop cards here</div>')+'</section>'}).join('')+'</div>');
 }else{
  $('panel').insertAdjacentHTML('beforeend','<div class="toolbar">'+searchBox('Search titles, notes, URLs or filenames...')+(tab==='audits'?'<select class="filter" id="audit-filter" aria-label="Filter audit issues"><option value="all">All statuses</option>'+auditStatuses.map(s=>'<option value="'+s+'" '+(s===auditFilter?'selected':'')+'>'+human(s)+'</option>').join('')+'</select>':'')+'</div><div class="library-grid" id="results"></div>');renderResults();
 }
}
function boardCard(i,c){
 const task=c==='tasks', status=task?(i.done?'done':'todo'):i.status;
 return '<article class="card '+(task&&i.done?'done-task':'')+'" draggable="true" data-card="'+esc(i.id)+'"><div class="card-head"><span class="drag" title="Drag card">⠿</span>'+(task?'<input type="checkbox" aria-label="Mark '+esc(i.title)+' complete" data-toggle="'+esc(i.id)+'" '+(i.done?'checked':'')+'>':'')+'<div class="card-title">'+esc(i.title)+'</div><button class="icon" data-edit="'+c+'" data-id="'+esc(i.id)+'" aria-label="Edit '+esc(i.title)+'">✎</button></div>'+((task?i.description:i.notes)?'<p>'+esc(task?i.description:i.notes)+'</p>':'')+'<div class="card-meta">'+(task?'<span class="tag '+i.priority+'">'+human(i.priority)+' priority</span>'+(i.dueDate?'<span class="'+(!i.done&&i.dueDate<today()?'overdue':'')+'">Due '+esc(date(i.dueDate))+'</span>':''):(url(i.url)?'<a href="'+esc(url(i.url))+'" target="_blank" rel="noopener noreferrer">Open reference ↗</a>':'')+(i.previousWorkflowStage?'<span>Previously: '+esc(human(i.previousWorkflowStage))+'</span>':''))+'<label>Move <select data-move="'+esc(i.id)+'" aria-label="Move '+esc(i.title)+'">'+stages[c].map(s=>'<option value="'+s+'" '+(s===status?'selected':'')+'>'+labels[s]+'</option>').join('')+'</select></label></div></article>';
}
function libraryCard(i,c){
 const tag=(value)=>value?'<span class="tag '+esc(value)+'">'+esc(human(value))+'</span>':'';
 return '<article class="library-card"><div class="card-top"><span class="folder-large">'+({research:'⌕',audits:'!',strategies:'✦'}[c])+'</span><div class="card-heading"><h3>'+esc(i.title)+'</h3><small>Updated '+esc(date(i.updatedAt))+'</small></div><button class="icon" data-edit="'+c+'" data-id="'+esc(i.id)+'" aria-label="Edit '+esc(i.title)+'">✎</button></div><div class="tags">'+tag(i.type||i.category)+tag(i.severity)+tag(i.status)+'</div>'+(i.notes?'<p>'+esc(i.notes)+'</p>':'')+(url(i.url)?'<a href="'+esc(url(i.url))+'" target="_blank" rel="noopener noreferrer">↗ '+esc(i.url)+'</a>':'')+(i.attachments||[]).map(f=>'<button class="file-chip" data-download="'+esc(f.id)+'" title="Download '+esc(f.name)+'"><span class="file-ext">'+esc(f.name.split('.').pop().slice(0,6).toUpperCase())+'</span><span>'+esc(f.name)+'</span>↓</button>').join('')+'<div class="library-footer"><span>'+i.attachments.length+' attachment'+(i.attachments.length===1?'':'s')+'</span><button class="link-button" data-edit="'+c+'" data-id="'+esc(i.id)+'">Edit details</button></div></article>';
}
function field(label,name,val='',type='text',required=false){return '<div class="field"><label for="f-'+name+'">'+label+(required?' *':'')+'</label><input id="f-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(val)+'" '+(required?'required':'')+'></div>'}
function area(label,name,val='',long=false){return '<div class="field"><label for="f-'+name+'">'+label+'</label><textarea id="f-'+name+'" name="'+name+'" class="'+(long?'long':'')+'">'+esc(val)+'</textarea></div>'}
function select(label,name,options,val){return '<div class="field"><label for="f-'+name+'">'+label+'</label><select id="f-'+name+'" name="'+name+'">'+options.map(s=>'<option value="'+esc(s)+'" '+(s===val?'selected':'')+'>'+esc(labels[s]||human(s))+'</option>').join('')+'</select></div>'}
function openEditor(c,id=null){
 const p=project();if(c!=='project'&&!p)return;const item=id?(c==='project'?state.projects.find(x=>x.id===id):p[c].find(x=>x.id===id)):null;
 if(id&&!item)return;
 edit={c,id,projectId:p?.id};const names={project:'project',tasks:'task',articles:'article',research:'research entry',audits:'audit issue',strategies:'strategy'};$('editor-title').textContent=(item?'Edit ':'Add ')+names[c];
 $('delete-item').classList.toggle('hidden',!item);
 let fields='';
 if(c==='project') fields=field('Project name','name',item?.name,'text',true)+area('Description','description',item?.description);
 else{
 fields=field(c==='articles'?'Article title / topic':c==='audits'?'Issue / error title':'Title','title',item?.title,'text',true);
 if(c==='tasks')fields+=area('Details','description',item?.description)+'<div class="form-grid">'+select('Priority','priority',['low','medium','high'],item?.priority||'medium')+field('Due date','dueDate',item?.dueDate,'date')+'</div>'+select('Section','status',stages.tasks,item?.done?'done':'todo');
 if(c==='articles')fields+=select('Section','status',stages.articles,item?.status||'topic')+field('Article / reference URL','url',item?.url,'url')+area('Notes','notes',item?.notes);
 if(libraries.includes(c)){
  if(c==='audits')fields+='<div class="form-grid">'+select('Issue type','type',['SEO','Technical','Content','Design / UI','Performance','Other'],item?.type||'SEO')+select('Severity','severity',['low','medium','high','critical'],item?.severity||'medium')+'</div>'+select('Status','status',auditStatuses,item?.status||'open');
  if(c==='strategies')fields+='<div class="form-grid">'+select('Category','category',['SEO','Content','Marketing','Product','Development','Operations','Other'],item?.category||'Content')+select('Status','status',strategyStatuses,item?.status||'idea')+'</div>';
  fields+=field(c==='audits'?'Affected URL':'URL / Reference link','url',item?.url,'url')+area(c==='audits'?'Issue details / Notes':c==='strategies'?'Strategy / Plan / Notes':'Text / Notes','notes',item?.notes,c==='strategies');
  fields+='<div class="field"><label for="files">Attachments (up to 50 MB each)</label><div class="attachment-picker"><input type="file" id="files" multiple name="files"><p class="subtle">PDF, Markdown, Word, Excel, CSV, images, or other files.</p></div></div>';
  if(item?.attachments?.length)fields+='<div class="field"><label>Saved attachments — uncheck to remove</label>'+item.attachments.map(f=>'<label class="keep-file"><input type="checkbox" name="keep" value="'+esc(f.id)+'" checked>'+esc(f.name)+'</label>').join('')+'</div>';
 }
 }
 $('fields').innerHTML=fields;$('editor').showModal();
}
function closeEditor(){if($('editor').open)$('editor').close();edit=null}
function database(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>{dbPromise=null;reject(req.error)}});return dbPromise}
async function fileBatch(puts=[],deletes=[]){if(!puts.length&&!deletes.length)return;const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),st=tx.objectStore(STORE);for(const f of puts)st.put(f);for(const id of deletes)st.delete(id);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('File storage failed'))})}
async function getFile(id){const db=await database();return new Promise((resolve,reject)=>{const r=db.transaction(STORE).objectStore(STORE).get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function download(blob,name){const link=document.createElement('a'),u=URL.createObjectURL(blob);link.href=u;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)}
async function saveEditor(e){
 e.preventDefault();if(!edit)return;const current=edit,{c,id}=current,p=state.projects.find(x=>x.id===current.projectId),f=new FormData(e.target),v=Object.fromEntries(f),button=$('save-item');
 button.disabled=true;
 try{
 if(c==='project'){const name=v.name.trim();if(!name)throw Error('Enter a project name.');if(id){const item=state.projects.find(x=>x.id===id);if(!item)throw Error('Project not found.');Object.assign(item,{name,description:v.description.trim()})}else{const item={id:uid(),name,description:v.description.trim(),createdAt:now()};for(const k of collections)item[k]=[];state.projects.push(item);projectId=item.id;tab='tasks';query=''}}
 else{
  if(!p)throw Error('Project no longer exists.');const old=id?p[c].find(x=>x.id===id):null,title=v.title.trim();if(!title)throw Error('Enter a title.');const data={...old,id:id||uid(),title,createdAt:old?.createdAt||now(),updatedAt:now()};
  let removed=[];
  if(c==='tasks')Object.assign(data,{description:v.description.trim(),priority:v.priority,dueDate:v.dueDate,done:v.status==='done',completedAt:v.status==='done'?(old?.completedAt||now()):''});
  else{if(v.url&&!url(v.url.trim()))throw Error('Use a valid HTTP or HTTPS URL.');Object.assign(data,{url:v.url.trim(),notes:v.notes.trim()});if(c==='articles')data.status=v.status}
  if(libraries.includes(c)){
   if(c==='audits')Object.assign(data,{type:v.type,severity:v.severity,status:v.status});
   if(c==='strategies')Object.assign(data,{category:v.category,status:v.status});
   const picked=Array.from($('files').files);if(picked.some(f=>f.size>50*1024*1024))throw Error('Each attachment must be 50 MB or smaller.');
   const keep=new Set(f.getAll('keep'));data.attachments=(old?.attachments||[]).filter(x=>keep.has(x.id));removed=(old?.attachments||[]).filter(x=>!keep.has(x.id)).map(x=>x.id);
   const records=picked.map(file=>({id:uid(),name:file.name,size:file.size,type:file.type||'application/octet-stream',blob:file}));
   await fileBatch(records);data.attachments.push(...records.map(({blob,...meta})=>meta));
  }
  if(old)Object.assign(old,data);else p[c].unshift(data);
  if(save()){try{await fileBatch([],removed)}catch(e){console.warn(e)}}else{closeEditor();render();return}
 }
 const ok=save();closeEditor();render();if(ok)toast('Changes saved.');
 }catch(e){console.error(e);toast(e.message||'Could not save.')}finally{button.disabled=false}
}
async function deleteEditor(){if(!edit)return;const {c,id,projectId:pid}=edit,p=state.projects.find(x=>x.id===pid);
 if(!confirm(c==='project'?'Delete this project and all its entries? Export a backup first if needed.':'Delete this entry?'))return;
 let ids=[];
 if(c==='project'){const item=state.projects.find(x=>x.id===id);if(item)ids=libraries.flatMap(k=>item[k].flatMap(i=>i.attachments.map(f=>f.id)));state.projects=state.projects.filter(x=>x.id!==id);projectId=null}
 else if(p){const entry=p[c].find(x=>x.id===id);ids=(entry?.attachments||[]).map(f=>f.id);p[c]=p[c].filter(x=>x.id!==id)}
 if(save()){try{await fileBatch([],ids)}catch(e){console.warn(e)}}
 closeEditor();render();toast('Entry removed.');
}
function move(id,status){const p=project();if(!p||!stages[tab]?.includes(status))return;const i=p[tab].find(x=>x.id===id);if(!i)return;if(tab==='tasks'){i.done=status==='done';i.completedAt=i.done?(i.completedAt||now()):''}else i.status=status;i.updatedAt=now();save();render()}
function toData(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})}
function fromData(data){const i=data.indexOf(',');if(i<0||!/^data:.*;base64,/.test(data.slice(0,i+1)))throw Error('Invalid attachment in backup');const raw=atob(data.slice(i+1)),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));return new Blob([bytes],{type:data.slice(5,i).split(';')[0]})}
async function exportBackup(){
 $('export').disabled=true;
 try{const payload={...state,app:'OfficeFlow',exportedAt:now(),attachmentData:[]};
  for(const p of state.projects)for(const c of libraries)for(const i of p[c])for(const f of i.attachments){const r=await getFile(f.id);if(!r?.blob)throw Error('Missing attachment: '+f.name+'. Restore or remove this attachment before backing up.');payload.attachmentData.push({...f,dataUrl:await toData(r.blob)})}
  download(new Blob([JSON.stringify(payload)],{type:'application/json'}),'officeflow-backup-'+today()+'.json');toast('Backup downloaded.');
 }catch(e){toast(e.message||'Backup failed.')}finally{$('export').disabled=false}
}
async function importBackup(file){
 if(!file)return;
 try{const raw=JSON.parse(await file.text()),incoming=normalize(raw);
 if(!confirm('Import '+incoming.projects.length+' project(s)? This replaces the current workspace. Export a backup first if you need it.'))return;
 const entries=new Map((Array.isArray(raw.attachmentData)?raw.attachmentData:[]).filter(x=>x?.id).map(x=>[x.id,x]));const records=[];
 for(const p of incoming.projects)for(const c of libraries)for(const i of p[c])for(const f of i.attachments){const stored=entries.get(f.id);if(!stored?.dataUrl)throw Error('Backup is missing attachment: '+f.name);const blob=fromData(stored.dataUrl);if(blob.size>50*1024*1024)throw Error('An attachment exceeds the 50 MB limit.');f.id=uid();f.size=blob.size;records.push({...f,blob})}
 await fileBatch(records);const previous=state;state=incoming;if(!save()){state=previous;throw Error('Could not import data; browser storage is unavailable or full.')}home();toast('Backup imported.');
 }catch(e){console.error(e);toast(e.message||'Invalid backup.')}finally{$('backup-input').value=''}
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-create],[data-open],[data-tab],[data-edit],[data-download]');if(!b)return;
 if(b.dataset.create)openEditor(b.dataset.create);
 else if(b.dataset.open)openProject(b.dataset.open);
 else if(b.dataset.tab){tab=b.dataset.tab;query='';auditFilter='all';render()}
 else if(b.dataset.edit)openEditor(b.dataset.edit,b.dataset.id);
 else if(b.dataset.download){try{const file=await getFile(b.dataset.download);if(!file?.blob)throw Error('Attachment not found');download(file.blob,file.name)}catch(e){toast(e.message)}}
});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('article[data-open]')){e.preventDefault();openProject(e.target.dataset.open)}});
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;renderResults()}});
document.addEventListener('change',e=>{if(e.target.dataset.toggle)move(e.target.dataset.toggle,e.target.checked?'done':'todo');else if(e.target.dataset.move)move(e.target.dataset.move,e.target.value);else if(e.target.id==='audit-filter'){auditFilter=e.target.value;renderResults()}});
document.addEventListener('dragstart',e=>{const card=e.target.closest('[data-card]');if(!card)return;drag={id:card.dataset.card,tab,projectId};e.dataTransfer.setData('text/plain',drag.id);e.dataTransfer.effectAllowed='move';card.classList.add('dragging')});
document.addEventListener('dragover',e=>{const col=e.target.closest('[data-status]');if(!col||!drag||drag.tab!==tab||drag.projectId!==projectId)return;e.preventDefault();document.querySelectorAll('.column.over').forEach(x=>{if(x!==col)x.classList.remove('over')});col.classList.add('over');e.dataTransfer.dropEffect='move'});
document.addEventListener('dragleave',e=>{const col=e.target.closest('[data-status]');if(col&&!col.contains(e.relatedTarget))col.classList.remove('over')});
document.addEventListener('drop',e=>{const col=e.target.closest('[data-status]');if(!col||!drag)return;e.preventDefault();if(drag.tab===tab&&drag.projectId===projectId)move(drag.id,col.dataset.status);drag=null});
document.addEventListener('dragend',()=>{drag=null;document.querySelectorAll('.dragging,.over').forEach(x=>x.classList.remove('dragging','over'))});
$('editor-form').addEventListener('submit',saveEditor);$('close-dialog').onclick=$('cancel').onclick=closeEditor;$('delete-item').onclick=deleteEditor;$('editor').addEventListener('close',()=>{edit=null});$('home').onclick=$('crumb-home').onclick=home;$('open-menu').onclick=()=>$('sidebar').classList.add('open');$('close-menu').onclick=()=>$('sidebar').classList.remove('open');$('export').onclick=exportBackup;$('import').onclick=()=>$('backup-input').click();$('backup-input').onchange=e=>importBackup(e.target.files[0]);
render();if(storageError){$('save-label').textContent='Storage unavailable';toast('Previous data could not be read. Import a backup if available.')}
})();
