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
 w.eval(fs.readFileSync(path.join(root,'cloud.js'),'utf8'));w.eval(fs.readFileSync(path.join(root,'app.js'),'utf8'));
 return {dom,w,d:w.document,cloud:w.officeFlowCloud,el:id=>w.document.getElementById(id)};
}
async function login(x,email){x.el('authEmail').value=email;x.el('authPassword').value='not-a-real-password';x.el('authForm').dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await wait(50);assert(!x.el('officeflowShell').classList.contains('hidden'),'login did not open');}
(async()=>{
 const unconfigured=device(false);await wait(10);assert(unconfigured.el('officeflowShell').classList.contains('hidden'));assert(unconfigured.el('authSubmit').disabled);unconfigured.dom.window.close();
 const a=device();await wait(10);assert(a.el('officeflowShell').classList.contains('hidden'));
 a.el('authSignup').click();assert.equal(a.el('authName').required,true);a.el('authName').value='Test-User';a.el('authEmail').value='test@example.test';a.el('authPassword').value='short';await a.cloud.submitAuth();assert.equal(signups.length,0);
 a.el('authPassword').value='strong-test-only-password';await a.cloud.submitAuth();assert.equal(signups[0].options.data.display_name,'Test-User');assert.equal(a.el('authName').disabled,true);
 await login(a,'alice@example.test');
 a.el('welcomeCreateBtn').click();a.el('fieldName').value='Private Alice project';a.el('fieldDescription').value='Only Alice';a.el('modalForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(30);
 assert.equal(rows.get('alice').workspace.projects[0].name,'Private Alice project');
 a.el('addTaskBtn').click();a.el('fieldTitle').value='Alice task';a.el('modalForm').dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await wait(20);assert.equal(rows.get('alice').workspace.projects[0].tasks.length,1);
 const b=device();await wait(10);await login(b,'alice@example.test');assert(b.el('projectGrid').textContent.includes('Private Alice project'));
 // Cloud files isolated by path and persist across same-account devices.
 const blob=new a.w.Blob(['private test']);
 await a.cloud.upload({id:'f1',blob});assert.equal((await b.cloud.download('f1')).size,blob.size);
 // Another account is empty and cannot address Alice's files.
 const c=device();await wait(10);await login(c,'bob@example.test');assert.equal(rows.get('bob').workspace.projects.length,0);await assert.rejects(()=>c.cloud.download('f1'));
 // Two writers based on same revision cannot overwrite each other silently.
 let aw=JSON.parse(JSON.stringify(rows.get('alice').workspace));aw.projects[0].name='Device A updated';assert.equal(await a.cloud.save(aw),true);
 let bw=JSON.parse(JSON.stringify(aw));bw.projects[0].name='Device B conflict';assert.equal(await b.cloud.save(bw),false);assert(b.cloud.conflict);assert.equal(rows.get('alice').workspace.projects[0].name,'Device A updated');
 await b.cloud.manualSync();assert.equal(b.cloud.conflict,false);assert(b.el('projectGrid').textContent.includes('Device A updated'));
 await a.cloud.signOut();await wait(10);assert(a.el('officeflowShell').classList.contains('hidden'));assert(!a.el('projectGrid').textContent.includes('Private Alice'));assert(!a.el('projectTitle').textContent);
 for(const x of [a,b,c])x.dom.window.close();
 console.log('PASS: fail-closed config, login gate, project + task cloud writes, cross-device load, account isolation with mock server, private-file access, revision conflict handling and logout.');
})().catch(e=>{console.error(e);process.exit(1)});
