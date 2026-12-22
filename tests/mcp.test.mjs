import assert from 'node:assert/strict';
import {makeServer} from '../supabase/functions/officeflow-mcp/server.mjs';
const base='https://test.supabase.co',res=base+'/functions/v1/officeflow-mcp';
const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const clone=structuredClone;
const rows={officeflow_mcp_clients:[],officeflow_mcp_requests:[],officeflow_mcp_grants:[],officeflow_workspaces:[
 {user_id:a,workspace:{projects:[{id:'one',name:'Yarn project',tasks:[{id:'t1',title:'Original',stage:'todo',done:false,repeat:'weekly',dueDate:'2026-12-22',updatedAt:'original'}],articles:[{id:'ar1',title:'Public article',attachments:[{id:'file1',name:'notes.md',size:2}]}],research:[{id:'r1',title:'Competitor',notes:'sample'}],audits:[{id:'audit1',title:'Fix issue'}],strategies:[{id:'s1',title:'Plan'}],keywords:[{id:'kw',keyword:'knitting'}],seoRows:[{id:'seo1',clicks:5,impressions:10}]},{id:'two',name:'Second',tasks:[{id:'t2',title:'Unique project B'}]}],activity:[],settings:{theme:'dark'}},revision:1},
 {user_id:b,workspace:{projects:[{id:'otherUser',name:'Private second user',tasks:[]}]},revision:4}
]};
let casConflict=false;
const response=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
async function mockFetch(url,options={}){
 const u=new URL(url),headers=new Headers(options.headers),method=options.method||'GET';
 if(u.pathname==='/auth/v1/user'){
  const id=headers.get('authorization')==='Bearer mock.a.jwt'?a:headers.get('authorization')==='Bearer mock.b.jwt'?b:null;
  return id?response({id,email:id+'@example.test'}):response({},401);
 }
 assert.equal(headers.get('authorization'),'Bearer TEST_SERVICE');
 if(u.pathname.startsWith('/storage/v1/object/sign/')){
  assert.equal(u.pathname,'/storage/v1/object/sign/officeflow-attachments/'+a+'/file1');
  return response({signedURL:'/object/sign/officeflow-attachments/'+a+'/file1?token=mock'});
 }
 const table=u.pathname.split('/').at(-1);assert.ok(rows[table]);const data=rows[table];
 const matches=r=>[...u.searchParams].every(([k,v])=>{
  if(['select','order','limit'].includes(k))return true;
  if(k==='or')return v.slice(1,-1).split(',').some(x=>{const [col,,val]=x.split('.');return r[col]===val});
  if(v.startsWith('eq.'))return String(r[k])===v.slice(3);
  if(v.startsWith('gt.'))return String(r[k])>v.slice(3);
  if(v.startsWith('lt.'))return String(r[k])<v.slice(3);
  throw Error('Unknown filter '+k+'='+v)
 });
 const selected=data.filter(matches);
 if(method==='GET'){
  const list=selected.slice(0,Number(u.searchParams.get('limit')||selected.length)).map(x=>clone(x));
  if(table==='officeflow_mcp_grants'&&(u.searchParams.get('select')||'').includes('officeflow_mcp_clients'))for(const g of list)g.officeflow_mcp_clients={name:rows.officeflow_mcp_clients.find(c=>c.id===g.client_id)?.name};
  return response(list);
 }
 if(method==='POST'){const row={id:crypto.randomUUID(),created_at:new Date().toISOString(),status:'pending',...JSON.parse(options.body)};data.push(row);return response([clone(row)],201);}
 if(method==='PATCH'){
  if(table==='officeflow_workspaces'&&casConflict){casConflict=false;data[0].revision++;data[0].workspace.projects[1].tasks.push({id:'parallel',title:'Concurrent browser change'});return response([]);}
  const body=JSON.parse(options.body);for(const r of selected)Object.assign(r,body);return response(clone(selected));
 }
 if(method==='DELETE'){rows[table]=data.filter(r=>!selected.includes(r));return response(clone(selected));}
 throw Error('Unknown method');
}
const server=makeServer({supabaseUrl:base,serviceKey:'TEST_SERVICE',anonKey:'TEST_PUBLIC',fetcher:mockFetch});
const api=(path='',options={})=>server(new Request(res+path,options));
const js=(path,body,auth)=>api(path,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)});
const form=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)});
const rpc=(name,params,auth)=>js('',{jsonrpc:'2.0',id:1,method:name,params},auth);
const call=(name,args,auth)=>rpc('tools/call',{name,arguments:args},auth);
const val=async response=>{assert.equal(response.status,200);const j=await response.json();assert.equal(j.result.isError,false,j.result.content?.[0]?.text);return j.result.structuredContent};
const err=async response=>{assert.equal(response.status,200);const j=await response.json();assert.equal(j.result.isError,true);return j.result.content[0].text};
const digest=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('base64url');
const redirectURI='https://chatgpt.com/connector_platform_oauth_redirect';
assert.equal((await api('/.well-known/oauth-protected-resource')).status,200);
const authMeta=await (await api('/.well-known/openid-configuration')).json();assert.equal(authMeta.issuer,res);
assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'})).status,401);
assert.equal((await api()).status,401);
const toolList=await (await rpc('tools/list',{})).json();assert.equal(toolList.result.tools.length,9);
const unauth=await call('list_projects',{});assert.equal(unauth.status,401);assert.match(unauth.headers.get('WWW-Authenticate'),/resource_metadata=/);
assert.equal((await js('/register',{redirect_uris:['https://evil.test/callback']})).status,400);
assert.equal((await api('',{method:'GET',headers:{Origin:'https://evil.test'}})).status,403);
const register=async (method='none')=>{
 const r=await js('/register',{client_name:'Test AI',redirect_uris:[redirectURI],token_endpoint_auth_method:method});assert.equal(r.status,201);return r.json();
};
const client=await register(),client2=await register('client_secret_post');
async function start(c){
 const verifier=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),challenge=await digest(verifier);
 const query={client_id:c.client_id,redirect_uri:redirectURI,response_type:'code',state:'test-state',code_challenge_method:'S256',code_challenge:challenge,scope:'officeflow.read officeflow.tasks.write',resource:res};
 const r=await api('/authorize?'+new URLSearchParams(query));assert.equal(r.status,303);
 return {request:new URL(r.headers.get('location')).searchParams.get('request'),verifier};
}
async function connect(c,browser,readonly=false){
 const {request,verifier}=await start(c);
 assert.equal((await api('/consent?request='+request)).status,401);
 const details=await api('/consent?request='+request,{headers:{Authorization:'Bearer '+browser}});assert.equal(details.status,200);
 const consent=await js('/consent',{request_id:request,decision:'approve',read_only:readonly},browser);assert.equal(consent.status,200);
 const result=await consent.json(),u=new URL(result.redirect_url);assert.equal(u.searchParams.get('state'),'test-state');assert.equal(u.searchParams.get('iss'),res);
 const code=u.searchParams.get('code');
 const args={client_id:c.client_id,grant_type:'authorization_code',redirect_uri:redirectURI,code,code_verifier:verifier,resource:res,...(c.client_secret?{client_secret:c.client_secret}:{})};
 assert.equal((await form('/token',{...args,code_verifier:'z'.repeat(43)})).status,400);
 assert.equal((await form('/token',{...args,redirect_uri:'https://chatgpt.com/other'})).status,400);
 const issued=await form('/token',args);assert.equal(issued.status,200,await issued.clone().text());
 assert.equal((await form('/token',args)).status,400);
 return issued.json();
}
const token=await connect(client,'mock.a.jwt'),readOnly=await connect(client2,'mock.b.jwt',true);
assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'},token.access_token)).status,200);
assert.equal((await api('',{headers:{Authorization:'Bearer '+token.access_token}})).status,405);
assert.equal((await val(await call('list_projects',{},token.access_token))).total,2);
assert.equal((await val(await call('list_projects',{},readOnly.access_token))).items[0].id,'otherUser');
assert.match(await err(await call('get_project',{project_id:'otherUser'},token.access_token)),/not found/);
assert.match(await err(await call('get_project',{project_id:'one'},readOnly.access_token)),/not found/);
const p=await val(await call('get_project',{project_id:'one'},token.access_token));assert.equal(p.seo_totals.clicks,5);
const data=await val(await call('search_project',{project_id:'one',query:'Competitor'},token.access_token));assert.equal(data.items[0].collection,'research');
assert.equal((await val(await call('list_project_records',{project_id:'one',collection:'keywords'},token.access_token))).items[0].keyword,'knitting');
assert.match(await err(await call('get_project_record',{project_id:'two',collection:'tasks',record_id:'t1'},token.access_token)),/not found/);
assert.equal((await val(await call('list_project_files',{project_id:'one'},token.access_token))).total,1);
const file=await val(await call('get_project_file',{project_id:'one',file_id:'file1'},token.access_token));assert.ok(file.download_url.includes('/storage/v1/object/sign/'));
assert.match(await err(await call('get_project_file',{project_id:'two',file_id:'file1'},token.access_token)),/not found/);
assert.equal((await call('add_task',{project_id:'otherUser',title:'Blocked'},readOnly.access_token)).status,403);
assert.match(await err(await call('add_task',{project_id:'one',title:'Invalid',dueDate:'2026-02-31'},token.access_token)),/dueDate/);
const args={project_id:'one',title:'AI-created task',priority:'high',dueDate:'2026-12-25',request_id:crypto.randomUUID()};
casConflict=true;
const created=await val(await call('add_task',args,token.access_token));assert.equal(created.task.priority,'high');assert.equal(rows.officeflow_workspaces[0].workspace.projects[1].tasks.length,2);
const retry=await val(await call('add_task',args,token.access_token));assert.equal(retry.task.id,created.task.id);assert.equal(retry.already_created,true);
assert.match(await err(await call('update_task',{project_id:'two',task_id:created.task.id,title:'Wrong'},token.access_token)),/not found/);
assert.match(await err(await call('update_task',{project_id:'one',task_id:'t1',stage:'done',expected_updated_at:'stale'},token.access_token)),/changed/);
const done=await val(await call('update_task',{project_id:'one',task_id:'t1',stage:'done',expected_updated_at:'original'},token.access_token));assert.equal(done.task.done,true);
const w=rows.officeflow_workspaces[0].workspace;assert.equal(w.settings.theme,'dark');assert.equal(w.projects[0].tasks.find(t=>t.title==='Original'&&!t.done).dueDate,'2026-12-29');assert.equal(rows.officeflow_workspaces[1].revision,4);
const refreshArgs={client_id:client.client_id,grant_type:'refresh_token',refresh_token:token.refresh_token,resource:res};
const rotated=await form('/token',refreshArgs);assert.equal(rotated.status,200);const newToken=await rotated.json();
assert.equal((await form('/token',refreshArgs)).status,400);
assert.equal((await call('list_projects',{},token.access_token)).status,401);
assert.equal((await call('list_projects',{},newToken.access_token)).status,200);
const connA=await (await api('/connections',{headers:{Authorization:'Bearer mock.a.jwt'}})).json(),connB=await (await api('/connections',{headers:{Authorization:'Bearer mock.b.jwt'}})).json();
assert.equal(connA.connections.length,1);assert.equal(connB.connections.length,1);
assert.equal((await js('/connections',{connection_id:connA.connections[0].id},'mock.b.jwt')).status,200);assert.equal((await call('list_projects',{},newToken.access_token)).status,200);
assert.equal((await js('/connections',{connection_id:connA.connections[0].id},'mock.a.jwt')).status,200);assert.equal((await call('list_projects',{},newToken.access_token)).status,401);
assert.equal((await call('list_projects',{},readOnly.access_token)).status,200);
const denied=await start(client);
const d=await (await js('/consent',{request_id:denied.request,decision:'deny'},'mock.a.jwt')).json();assert.equal(new URL(d.redirect_url).searchParams.get('error'),'access_denied');
assert.equal((await js('/consent',{request_id:denied.request,decision:'approve'},'mock.a.jwt')).status,400);
console.log('PASS: MCP initialize, discovery, registration, PKCE, exact redirect, authenticated consent, denial, one-time code, read-only, two account/project isolation, file ownership, write validation, idempotency, concurrent browser revision merge, recurring tasks, refresh rotation and revocation.');
