(() => {
'use strict';
const $=id=>document.getElementById(id),cfg=window.OFFICEFLOW_CLOUD_CONFIG;
const requestId=new URLSearchParams(location.search).get('request');
const url=cfg.url.replace(/\/$/,'')+'/functions/v1/officeflow-mcp';
let client,session=null,working=false;
const message=(value='',kind='')=>{$('status').textContent=value;$('status').className=kind};
const show=(id)=>['login','consent','manage'].forEach(x=>$(x).hidden=x!==id);
const safeRedirect=value=>{try{const u=new URL(value);return (u.protocol==='https:'&&['chatgpt.com','chat.openai.com','platform.openai.com','claude.ai','www.claude.ai','platform.claude.com','console.anthropic.com'].includes(u.hostname)&&(!u.port||u.port==='443')||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&!!u.port)&&!u.username&&!u.password&&!u.hash;}catch{return false}};
const request=async(path,body)=>{
 const {data,error}=await client.auth.getSession();if(error||!data.session)throw Error('Your session expired. Sign in again.');
 const response=await fetch(url+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+data.session.access_token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error_description||'Could not contact OfficeFlow.');
 return result;
};
const line=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
async function load(){
 message('Checking your connection…');
 try{
  const {data,error}=await client.auth.getSession();session=data?.session;
  if(error||!session){show('login');message();return;}
  if(requestId){
   if(!/^[0-9a-f-]{36}$/i.test(requestId))throw Error('Invalid connection request.');
   const d=await request('/consent?request='+encodeURIComponent(requestId));
   $('clientName').textContent=d.client_name+' is requesting permission to connect.';
   $('consentEmail').textContent=d.email;
   $('callback').textContent=d.redirect_uri;
   $('scopes').replaceChildren(line('li','Read your projects, records, SEO data and attachment metadata.'));
   if(d.scope.split(' ').includes('officeflow.tasks.write'))$('scopes').append(line('li','Add and update tasks in your projects.'));
   $('readOnlyRow').hidden=!d.scope.split(' ').includes('officeflow.tasks.write');
   $('readOnly').checked=false;
   show('consent');
  }else{
   const d=await request('/connections');
   $('serverUrl').value=url;$('manageEmail').textContent='Signed in as '+d.email;
   const list=$('connections');list.replaceChildren();
   if(!d.connections.length)list.append(line('p','No active AI connections.'));
   for(const c of d.connections){
    const row=line('div','');row.className='connection';
    const label=line('div','');label.append(line('strong',c.client_name),line('p',c.scope.includes('officeflow.tasks.write')?'Read + task updates':'Read only'),line('p','Connected '+new Date(c.created_at).toLocaleDateString()));
    const b=line('button','Revoke');b.type='button';
    b.onclick=async()=>{if(!confirm('Revoke access for '+c.client_name+'?'))return;b.disabled=true;try{await request('/connections',{connection_id:c.id});await load();message('Connection revoked.','ok')}catch(e){message(e.message,'error');b.disabled=false}};
    row.append(label,b);list.append(row);
   }
   show('manage');
  }
  message();
 }catch(e){message(e.message||'Could not load AI connections.','error');}
}
async function decide(decision){
 if(working)return;working=true;$('deny').disabled=$('approve').disabled=true;message('Saving your decision…');
 try{
  const d=await request('/consent',{request_id:requestId,decision,read_only:$('readOnly').checked});
  if(!safeRedirect(d.redirect_url))throw Error('Unsafe return URL. Open your AI client and reconnect.');
  location.assign(d.redirect_url);
 }catch(e){message(e.message,'error');working=false;$('deny').disabled=$('approve').disabled=false;}
}
async function init(){
 if(!cfg?.url||!cfg.publishableKey||!window.supabase){message('OfficeFlow cloud is unavailable.','error');return;}
 client=window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{storageKey:'officeflow-cloud-auth-v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:'pkce'}});
 $('loginForm').onsubmit=async e=>{
  e.preventDefault();if(working)return;working=true;$('loginButton').disabled=true;message('Signing in…');
  try{const {error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;await load();}
  catch(e){message(e.message,'error');}finally{$('password').value='';working=false;$('loginButton').disabled=false;}
 };
 $('approve').onclick=()=>decide('approve');$('deny').onclick=()=>decide('deny');
 $('switchAccount').onclick=async()=>{await client.auth.signOut({scope:'local'});await load()};
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(url);message('Server URL copied.','ok')}catch{$('serverUrl').select();message('Select and copy the server URL.')}};
 await load();
}
void init();
})();
