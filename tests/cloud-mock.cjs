const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{JSDOM}=require('jsdom');
const root=process.argv[2],rows=new Map(),files=new Map(),signups=[];
const blank=()=>({version:3,projects:[],activeProjectId:null});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fakeClient(){
 let user=null,authListener=null;
 function from(table){
  if(table!=='officeflow_workspaces')throw Error('unexpected table');
  let filters={},op='select',record;
  const b={select(){return b},eq(k,v){filters[k]=v;return b},insert(v){op='insert';record=v;return b},update(v){op='update';record=v;return b},async maybeSingle(){
    if(!user)return {error:{message:'unauthenticated'}};
    const uid=filters.user_id||record?.user_id;
    if(uid!==user.id)return {data:null,error:null};
    let row=rows.get(uid);
    if(op==='insert'){if(row)return {error:{code:'23505'}};row=JSON.parse(JSON.stringify(record));rows.set(uid,row);}
    if(op==='update'){if(!row||row.revision!==filters.revision)return {data:null,error:null};row={...row,...JSON.parse(JSON.stringify(record))};rows.set(uid,row);}
    return {data:row?JSON.parse(JSON.stringify(row)):null,error:null};
  },single(){return b.maybeSingle()}};return b
 }
 const client={from,auth:{onAuthStateChange(cb){authListener=cb;setTimeout(()=>cb('INITIAL_SESSION',null),0);},async getUser(){return {data:{user},error:null}},async signInWithPassword({email,password}){user={email,id:email.split('@')[0]};authListener('SIGNED_IN',{user});return {data:{session:{user}},error:null}},async signOut(){user=null;authListener('SIGNED_OUT',null);return {error:null}},async signUp(args){signups.push(args);return {data:{session:null},error:null}}},storage:{from(){return {async upload(key,blob){if(!user||!key.startsWith(user.id+'/')||files.has(key))return {error:{message:'denied'}};files.set(key,blob);return {error:null}},async download(key){if(!user||!key.startsWith(user.id+'/')||!files.has(key))return {error:{message:'denied'}};return {data:files.get(key),error:null}},async remove(keys){if(!user||keys.some(k=>!k.startsWith(user.id+'/')))return {error:{message:'denied'}};keys.forEach(k=>files.delete(k));return {error:null}}}}}};
 return client;
}
function device(configured=true){
 const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://ubaid-solo.github.io/OfficeFlow/',runScripts:'outside-only'});
 const w=dom.window;w.alert=()=>{};w.confirm=()=>true;w.OFFICEFLOW_CLOUD_CONFIG=configured?{url:'https://test.supabase.co',publishableKey:'sb_publishable_mock'}:{};w.supabase={createClient:fakeClient};
 for(const file of ['sync-core.js','cloud.js','v3.js','app.js'])w.eval(fs.readFileSync(path.join(root,file),'utf8'));
 return {dom,w,d:w.document,cloud:w.officeFlowCloud,el:id=>w.document.getElementById(id)};
}
async function login(x,email){x.el('authEmail').value=email;x.el('authPassword').value='not-a-real-password';x.el('authForm').dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await wait(50);assert(!x.el('officeflowShell').classList.contains('hidden'),'login did not open');}
(async()=>{
 const unconfigured=device(false);await wait(10);assert(unconfigured.el('officeflowShell').classList.contains('hidden'));assert(unconfigured.el('authSubmit').disabled);unconfigured.dom.window.close();
 const a=device();await wait(10);assert(a.el('officeflowShell').classList.contains('hidden'));
 a.el('authSignup').click();assert.equal(a.el('authName').required,true);a.el('authName').value='Test-User';a.el('authEmail').value='test@example.test';a.el('authPassword').value='short';await a.cloud.submitAuth();assert.equal(signups.length,0);
 a.el('authPassword').value='strong-test-only-password';await a.cloud.submitAuth();assert.equal(signups[0].options.data.display_name,'Test-User');assert.equal(a.el('authName').disabled,true);
 await login(a,'alice@example.test');
 assert(!a.el('projectList'));assert(!a.el('newProjectBtn'));assert(!a.el('topExportBtn'));assert(!a.el('cloudSignOut'));assert(!a.d.querySelector('[data-v3-nav=projects]'));assert.equal(a.d.querySelectorAll('[data-v3-nav=dashboard]').length,1);assert(!a.el('dashboardScreen').classList.contains('hidden'));assert.equal(a.d.querySelectorAll('#dashboardCreateBtn').length,1);
 a.el('dashboardCreateBtn').click();a.el('fieldName').value='Private Alice project';a.el('fieldDescription').value='Only Alice';a.el('modalForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(30);
 assert.equal(rows.get('alice').workspace.projects[0].name,'Private Alice project');
 a.d.querySelector('[data-v3-nav=dashboard]').click();assert.equal(a.el('projectGrid').querySelectorAll('[data-open-project]').length,1);assert(!a.el('dashboardScreen').classList.contains('hidden'));a.el('projectGrid').querySelector('[data-open-project]').click();assert(a.el('dashboardScreen').classList.contains('hidden'));assert(!a.el('projectScreen').classList.contains('hidden'));
 a.el('addTaskBtn').click();a.el('fieldTitle').value='Alice task';a.el('modalForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(20);assert.equal(rows.get('alice').workspace.projects[0].tasks.length,1);
 const b=device();await wait(10);await login(b,'alice@example.test');assert(b.el('projectGrid').textContent.includes('Private Alice project'));
 // Cloud files isolated by path and persist across same-account devices.
 const blob=new a.w.Blob(['private test']);
 await a.cloud.upload({id:'f1',blob});assert.equal((await b.cloud.download('f1')).size,blob.size);
 // Another account is empty and cannot address Alice's files.
 const c=device();await wait(10);await login(c,'bob@example.test');assert.equal(rows.get('bob').workspace.projects.length,0);await assert.rejects(()=>c.cloud.download('f1'));

 // V3 task flows: recurring task, checklist, tags, timer and Trash restore.
 a.el('addTaskBtn').click();a.el('fieldTitle').value='Recurring SEO review';
 a.d.querySelector('[name="v3Repeat"]').value='weekly';
 a.d.querySelector('[name="v3Checklist"]').value='Check indexing\nReview links';
 a.d.querySelector('[name="v3Tags"]').value='SEO, review';
 a.el('fieldDueDate').value='2026-12-21';
 a.el('modalForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(30);
 let p=rows.get('alice').workspace.projects[0],t=p.tasks.find(t=>t.title==='Recurring SEO review');
 assert.equal(t.checklist.length,2);assert.equal(t.repeat,'weekly');assert.equal(t.tags[0],'SEO');
 let check=a.d.querySelector('[data-v3-check]');check.checked=true;check.dispatchEvent(new a.w.Event('change',{bubbles:true}));await wait(20);
 assert(rows.get('alice').workspace.projects[0].tasks.find(x=>x.id===t.id).checklist[0].done);
 a.d.querySelector('[data-action="toggle-task"][data-id="'+t.id+'"]').click();await wait(30);
 p=rows.get('alice').workspace.projects[0];assert(p.tasks.find(x=>x.id===t.id).done);assert(p.tasks.some(x=>x.title===t.title&&!x.done&&x.dueDate==='2026-12-28'));
 a.d.querySelector('[data-action="delete-task"][data-id="'+t.id+'"]').click();await wait(20);
 assert(rows.get('alice').workspace.trash.some(e=>e.item.id===t.id));
 a.d.querySelector('[data-v3-nav="trash"]').click();a.d.querySelector('[data-v3-action="restore"]').click();await wait(30);
 assert(rows.get('alice').workspace.projects[0].tasks.some(x=>x.id===t.id));assert.equal(rows.get('alice').workspace.trash.length,0);
 // Dashboard and global search.
 a.d.querySelector('[data-v3-nav="day"]').click();assert(a.el('v3Page').textContent.includes('My Day'));
 a.el('v3GlobalSearch').click();a.el('v3GlobalQuery').value='Recurring';a.el('v3GlobalQuery').dispatchEvent(new a.w.Event('input',{bubbles:true}));assert(a.el('v3SearchResults').textContent.includes('Recurring SEO review'));
 a.d.querySelector('[data-v3-action="close-dialog"]').click();
 a.d.querySelector('[data-v3-nav="calendar"]').click();assert(a.d.querySelectorAll('[data-cal-date]').length>=28);a.d.querySelector('[data-v3-action="cal-week"]').click();assert.equal(a.d.querySelectorAll('[data-cal-date]').length,7);a.d.querySelector('[data-v3-action="cal-day"]').click();assert.equal(a.d.querySelectorAll('[data-cal-date]').length,1);
 // SEO CSV parser and manual reporting data.
 let testP={seoRows:[]};let csv='Date,Clicks,Impressions,CTR,Position\n2026-12-20,15,300,5%,8.2\n2026-12-21,20,500,4%,7.1';
 assert.equal(a.w.OfficeV3.importSEO(csv,testP),2);assert.equal(testP.seoRows[1].clicks,20);assert.equal(a.w.OfficeV3.importSEO(csv,testP),2);assert.equal(testP.seoRows.length,2);
 a.d.querySelector('[data-v3-nav="seo"]').click();a.d.querySelector('[data-v3-action="seo-manual"]').click();
 a.el('v3DialogForm').querySelector('[name="clicks"]').value='15';a.el('v3DialogForm').querySelector('[name="impressions"]').value='300';a.el('v3DialogForm').querySelector('[name="position"]').value='8.1';
 a.el('v3DialogForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(30);
 assert.equal(rows.get('alice').workspace.projects[0].seoRows[0].clicks,15);
 a.d.querySelector('[data-v3-nav="reports"]').click();assert(a.el('v3Page').textContent.includes('Private Alice project'));
 a.d.querySelector('[data-v3-nav="settings"]').click();assert.equal(a.d.querySelectorAll('[data-v3-action=backup]').length,1);assert.equal(a.d.querySelectorAll('[data-v3-action=signout]').length,1);assert.equal(a.d.querySelectorAll('[data-v3-action=sync]').length,1);a.el('v3Theme').value='dark';a.el('v3Theme').dispatchEvent(new a.w.Event('change',{bubbles:true}));await wait(20);assert.equal(a.d.documentElement.dataset.theme,'dark');
 // Different-device edits on different records must merge rather than overwrite.
 await b.cloud.refresh();let base=JSON.parse(JSON.stringify(rows.get('alice').workspace)),la=JSON.parse(JSON.stringify(base)),lb=JSON.parse(JSON.stringify(base));la.projects[0].description='Device A description';lb.projects[0].tasks[0].description='Device B task description';
 assert.equal(await a.cloud.save(la),true);assert.equal(await b.cloud.save(lb),true);assert.equal(rows.get('alice').workspace.projects[0].description,'Device A description');assert.equal(rows.get('alice').workspace.projects[0].tasks[0].description,'Device B task description');
 await a.cloud.refresh();await b.cloud.refresh();
 // Two writers based on same revision cannot overwrite each other silently.
 let aw=JSON.parse(JSON.stringify(rows.get('alice').workspace));let bw=JSON.parse(JSON.stringify(aw));aw.projects[0].name='Device A updated';assert.equal(await a.cloud.save(aw),true);
 bw.projects[0].name='Device B conflict';assert.equal(await b.cloud.save(bw),false);assert(b.cloud.conflict);assert.equal(rows.get('alice').workspace.projects[0].name,'Device A updated');
 await b.cloud.manualSync();assert.equal(b.cloud.conflict,false);assert(b.el('projectGrid').textContent.includes('Device A updated'));
 await a.cloud.signOut();await wait(10);assert(a.el('officeflowShell').classList.contains('hidden'));assert(!a.el('projectGrid').textContent.includes('Private Alice'));assert(!a.el('projectTitle').textContent);
 for(const x of [a,b,c])x.dom.window.close();
 console.log('PASS: dashboard-only projects, simplified navigation, auth gate, regression flows, account isolation, attachments, recurrence, checklist, tags, Trash restore, global search, month/week/day calendar, CSV parser, manual SEO, reporting, dark theme, disjoint-device merge, conflict handling and logout.');
})().catch(e=>{console.error(e);process.exit(1)});
