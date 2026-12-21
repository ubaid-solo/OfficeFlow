/* OfficeFlow: Supabase Auth, per-user workspace, optimistic cloud synchronization. */
(() => {
  'use strict';
  const cfg = window.OFFICEFLOW_CLOUD_CONFIG || {};
  const $ = id => document.getElementById(id);
  const TABLE = 'officeflow_workspaces', BUCKET = 'officeflow-attachments';
  const blank = () => ({ version: 4, activeProjectId: null, projects: [], trash: [], activity: [], settings: {} });
  const copy = value => JSON.parse(JSON.stringify(value));
  const fileIds = value => OfficeSync.allFileIds(value);
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
  const message = err => String(err?.message || err || 'Unexpected error');
  const publicKey = key => {
    if (typeof key !== 'string') return false;
    if (key.startsWith('sb_publishable_')) return true;
    try { return JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon'; }
    catch { return false; }
  };
  class OfficeFlowCloud {
    constructor() {
      this.client = null; this.user = null; this.revision = null;
      this.pending = null; this.running = null; this.conflict = false; this.base=null; this.draftSaved=false; this.inflight=null;
      this.initializing = false; this.loading = false; this.recovery = false;
      this.removals = new Set(); this.generation = 0; this.callbacks = null;
    }
    status(text, kind='info') {
      const label = document.querySelector('.save-status');
      if (label) { label.textContent = text; label.dataset.kind = kind; }
      this.callbacks?.onStatus?.(text, kind);
    }
    authMessage(text, kind='info') {
      $('authMessage').textContent = text; $('authMessage').dataset.kind = kind;
    }
    showGate() {
      $('cloudGate').classList.remove('hidden'); $('officeflowShell').classList.add('hidden');
      $('cloudEmail').textContent = ''; this.callbacks?.onLock?.();
    }
    showWorkspace(workspace) {
      $('cloudGate').classList.add('hidden'); $('officeflowShell').classList.remove('hidden');
      // Display metadata is cosmetic only; authorization uses the verified user ID.
      $('cloudEmail').textContent = this.user?.user_metadata?.display_name || this.user?.email || 'Signed in';
      this.callbacks?.onWorkspace?.(workspace);
    }
    mode(mode) {
      if(mode==='signup'&&cfg.signupAllowed===false)mode='login';
      const recovery = mode==='recovery', signup = mode==='signup';
      $('authForm').dataset.mode = mode;
      $('authHeading').textContent = recovery ? 'Choose a new password' : mode==='signup' ? 'Create your account' : mode==='forgot' ? 'Reset your password' : 'Welcome back';
      $('authDescription').textContent = recovery ? 'Set a new password for your private workspace.' : mode==='signup' ? 'Create an OfficeFlow account to sync your work.' : mode==='forgot' ? 'We will send a password reset link to your email address.' : 'Sign in to access your private workspace on any device.';
      $('authNameGroup').classList.toggle('hidden',!signup);
      $('authName').disabled = !signup;
      $('authName').required = signup;
      if(!signup) $('authName').value='';
      $('authEmailGroup').classList.toggle('hidden',recovery);
      $('authEmail').required = !recovery;
      $('authPasswordGroup').classList.toggle('hidden',mode==='forgot');
      $('authPassword').required = mode!=='forgot';
      $('authPassword').autocomplete = mode==='signup'||recovery?'new-password':'current-password';
      $('authSubmit').textContent = recovery?'Update password':mode==='signup'?'Create account':mode==='forgot'?'Send reset link':'Sign in';
      $('authLinks').classList.toggle('hidden',recovery);
      $('authSignup').classList.toggle('hidden',mode==='signup'||cfg.signupAllowed===false);
      $('authLogin').classList.toggle('hidden',mode==='login');
      $('authForgot').classList.toggle('hidden',mode==='forgot');
      $('authPassword').value='';$('authPassword').type='password';$('authShowPassword').textContent='Show';$('authPasswordHint').classList.toggle('hidden',!(signup||recovery)); this.authMessage('');
    }
    async start(callbacks) {
      this.callbacks = callbacks;
      this.showGate(); this.mode('login');
      $('authForm').addEventListener('submit', e => { e.preventDefault(); void this.submitAuth(); });
      $('authShowPassword').onclick=()=>{const f=$('authPassword');f.type=f.type==='password'?'text':'password';$('authShowPassword').textContent=f.type==='password'?'Show':'Hide';$('authShowPassword').setAttribute('aria-label',f.type==='password'?'Show password':'Hide password');};
      $('authSignup').onclick=()=>this.mode('signup');
      $('authLogin').onclick=()=>this.mode('login');
      $('authForgot').onclick=()=>this.mode('forgot');
      $('cloudSignOut').onclick=()=>void this.signOut();
      $('cloudSyncBtn').onclick=()=>void this.manualSync();
      if (!cfg.url || !cfg.publishableKey || !window.supabase) {
        $('authSubmit').disabled=true;
        this.authMessage('Cloud connection is not configured. No workspace data has been sent.', 'error');
        return;
      }
      // Only a public publishable/anon key can be used in browser code.
      if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cfg.url) || !publicKey(cfg.publishableKey)) {
        $('authSubmit').disabled=true; this.authMessage('Invalid public cloud configuration.', 'error'); return;
      }
      this.client=window.supabase.createClient(cfg.url,cfg.publishableKey,{
        auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'officeflow-cloud-auth-v1',flowType:'pkce'}
      });
      this.client.auth.onAuthStateChange((event,session)=>{
        // Auth callbacks must return synchronously before calling another SDK method.
        setTimeout(()=>void this.handleAuth(event,session),0);
      });
      window.addEventListener('focus',()=>void this.refresh());
      window.addEventListener('online',()=>void this.refresh());
      window.addEventListener('offline',()=>this.status('Offline — draft mode','error'));
      window.addEventListener('beforeunload',event=>{
        if((this.pending&&!this.draftSaved)||this.running||this.callbacks?.isBusy?.()){event.preventDefault();event.returnValue='';}
      });
      setInterval(()=>{ if(document.visibilityState==='visible') void this.refresh(); },20000);
      // INITIAL_SESSION is emitted by the SDK after callback URL/session recovery.
      this.authMessage('Checking your session…');
    }
    async submitAuth() {
      if(!this.client)return;
      const mode=$('authForm').dataset.mode, email=$('authEmail').value.trim();
      const password=$('authPassword').value;
      if(mode==='signup'&&cfg.signupAllowed===false){this.authMessage('New registration is disabled in the personal workspace.','error');return;}
      if((mode==='signup'||mode==='recovery')&&password.length<12){this.authMessage('Use at least 12 characters for your password.','error');return;}
      $('authSubmit').disabled=true; this.authMessage('Please wait…');
      try {
        if(mode==='login'){
          const {error}=await this.client.auth.signInWithPassword({email,password}); if(error)throw error;
          this.authMessage('Opening your workspace…');
        }else if(mode==='signup'){
          const name=$('authName').value.trim();
          if(!/^[A-Za-z0-9_-]{2,50}$/.test(name))throw Error('Enter a username using 2–50 letters, numbers, hyphens or underscores.');
          const {data,error}=await this.client.auth.signUp({email,password,options:{data:{display_name:name},emailRedirectTo:cfg.redirectTo||location.href.split('#')[0]}}); if(error)throw error;
          if(!data.session){this.mode('login');this.authMessage('Check your email and open the confirmation link in this browser, then sign in.','success');}
        }else if(mode==='forgot'){
          const {error}=await this.client.auth.resetPasswordForEmail(email,{redirectTo:cfg.redirectTo||location.href.split('#')[0]});if(error)throw error;
          this.authMessage('If this account exists, a password reset link will be sent.','success');
        }else if(mode==='recovery'){
          const {error}=await this.client.auth.updateUser({password});if(error)throw error;
          this.recovery=false; await this.client.auth.signOut(); this.mode('login'); this.authMessage('Password changed. Sign in with your new password.','success');
        }
      }catch(e){this.authMessage(message(e),'error')}finally{$('authPassword').value='';$('authSubmit').disabled=false;}
    }
    async handleAuth(event,session) {
      if(event==='PASSWORD_RECOVERY'){
        this.recovery=true;this.lock();this.mode('recovery');return;
      }
      if(this.recovery)return;
      if(!session?.user){this.lock();this.mode('login');return;}
      if(this.user?.id===session.user.id&&!this.initializing)return;
      if(this.initializing)return;
      const generation=++this.generation;this.initializing=true;
      this.showGate(); this.authMessage('Verifying your account and loading workspace…');
      try{
        // Server-side verification: do not trust user data parsed from local session storage.
        const {data,error}=await this.client.auth.getUser();if(error)throw error;
        if(generation!==this.generation)return;
        this.user=data.user; this.pending=null;this.conflict=false;this.removals.clear();
        const row=await this.readRow(true);
        if(generation!==this.generation)return;
        this.revision=Number(row.revision);this.base=copy(row.workspace);
        let draft=null;try{draft=await OfficeSync.vault.load(this.user.id)}catch{}
        if(generation!==this.generation)return;
        if(draft?.workspace&&draft?.base){
          const result=OfficeSync.merge(draft.base,draft.workspace,row.workspace);
          this.removals=new Set(draft.removals||[]);
          this.pending=result.conflicts.length?copy(draft.workspace):copy(result.value);
          this.conflict=!!result.conflicts.length;this.draftSaved=true;
          this.showWorkspace(this.pending);
          this.status(this.conflict?'Recovered draft — resolve conflict':'Recovered draft — syncing',this.conflict?'error':'info');
          if(!this.conflict)void this.flush();
        }else{this.showWorkspace(row.workspace);this.status('Cloud synced','success');}

      }catch(e){
        this.user=null;this.revision=null;this.showGate();
        this.authMessage('Could not open workspace: '+message(e)+'. Try signing in again.','error');
      }finally{this.initializing=false}
    }
    lock() {
      ++this.generation;this.user=null;this.revision=null;this.pending=null;this.base=null;this.inflight=null;this.draftSaved=false;
      this.conflict=false;this.removals.clear();this.showGate();
    }
    async readRow(create=false) {
      const uid=this.user?.id;if(!uid)throw Error('Please sign in again.');
      let {data,error}=await this.client.from(TABLE).select('workspace,revision').eq('user_id',uid).maybeSingle();
      if(error)throw error;
      if(!data&&create){
        const created=await this.client.from(TABLE).insert({user_id:uid,workspace:blank(),revision:0}).select('workspace,revision').maybeSingle();
        if(created.error&&created.error.code!=='23505')throw created.error;
        if(created.data)return created.data;
        ({data,error}=await this.client.from(TABLE).select('workspace,revision').eq('user_id',uid).single());
        if(error)throw error;
      }
      if(!data)throw Error('Workspace was not found.');return data;
    }
    persistDraft(snapshot) {
      if(!this.user||!this.base||!snapshot)return;
      const uid=this.user.id,generation=this.generation,base=copy(this.base);
      this.draftSaved=false;
      void OfficeSync.vault.save(uid,{base,workspace:copy(snapshot),removals:[...this.removals]}).then(()=>{if(generation===this.generation)this.draftSaved=true;}).catch(()=>{});
    }
    save(workspace) {
      if(!this.user||this.revision===null){this.status('Not signed in','error');return Promise.resolve(false);}
      this.pending=copy(workspace);this.persistDraft(this.pending);
      this.status(this.conflict?'Conflict — resolve or export':navigator.onLine===false?'Offline — draft queued':'Syncing…',this.conflict||navigator.onLine===false?'error':'info');
      return this.flush();
    }
    async flush() {
      if(this.running)return this.running;
      if(!this.user||!this.pending||this.conflict)return !this.pending;
      const generation=this.generation,uid=this.user.id;let attempts=0;
      const job=(async()=>{
        while(this.pending&&generation===this.generation&&!this.conflict){
          const snapshot=this.pending;this.pending=null;this.inflight=snapshot;const next=this.revision+1,base=copy(this.base);
          try{
            const {data,error}=await this.client.from(TABLE).update({workspace:snapshot,revision:next,updated_at:new Date().toISOString()}).eq('user_id',uid).eq('revision',this.revision).select('revision').maybeSingle();
            if(generation!==this.generation)return false;
            if(error)throw error;
            if(!data){
              const latest=await this.readRow();
              if(generation!==this.generation)return false;
              const local=this.pending||snapshot;
              const merged=OfficeSync.merge(base,local,latest.workspace);
              if(merged.conflicts.length||attempts++>=3||this.callbacks?.isBusy?.()){
                this.pending=local;this.conflict=true;this.inflight=null;this.persistDraft(local);
                this.status('Conflict — resolve or export','error');return false;
              }
              this.revision=Number(latest.revision);this.base=copy(latest.workspace);
              this.pending=copy(merged.value);this.inflight=null;this.persistDraft(this.pending);
              this.showWorkspace(this.pending);this.status('Merged device changes · syncing','info');continue;
            }
            this.revision=Number(data.revision);this.base=copy(snapshot);this.inflight=null;attempts=0;
            const refs=new Set([...fileIds(snapshot),...fileIds(this.pending)]);
            const cleanup=[...this.removals].filter(id=>!refs.has(id));
            if(cleanup.length){
              try{const result=await this.client.storage.from(BUCKET).remove(cleanup.map(id=>uid+'/'+id));if(!result.error)cleanup.forEach(id=>this.removals.delete(id));}
              catch(e){console.warn('Attachment cleanup deferred',e);}
            }
            if(this.pending)this.persistDraft(this.pending);
          }catch(e){
            if(generation!==this.generation)return false;
            this.pending=this.pending||snapshot;this.inflight=null;this.persistDraft(this.pending);
            this.status('Not synced — retry; draft queued','error');console.warn('Cloud save deferred',e);return false;
          }
        }
        if(generation===this.generation){this.status('Cloud synced','success');void OfficeSync.vault.clear(uid).catch(()=>{});this.draftSaved=false;return true;}
        return false;
      })();
      this.running=job;
      try{return await job}finally{if(this.running===job)this.running=null}
    }
    async refresh() {
      if(!this.user||this.loading||this.conflict)return false;
      if(this.running)return false;
      if(this.pending)return this.flush();
      if(this.callbacks?.isBusy?.())return false;
      this.loading=true;const generation=this.generation;
      try{
        const row=await this.readRow();
        if(generation!==this.generation||this.pending||this.running||this.callbacks?.isBusy?.())return false;
        if(Number(row.revision)!==this.revision){this.revision=Number(row.revision);this.base=copy(row.workspace);this.showWorkspace(row.workspace);}
        this.status('Cloud synced','success');return true;
      }catch(e){this.status('Connection unavailable','error');return false;}finally{this.loading=false}
    }
    async manualSync(){
      if(this.conflict){
        if(!confirm('Another device saved changes. Export your current backup first if needed. Reloading will discard your unsynced edits on this device. Reload the cloud workspace now?'))return;
        try{const row=await this.readRow();this.pending=null;this.conflict=false;this.removals.clear();this.revision=Number(row.revision);this.base=copy(row.workspace);void OfficeSync.vault.clear(this.user.id).catch(()=>{});this.showWorkspace(row.workspace);this.status('Cloud synced','success');}
        catch(e){this.status('Could not reload','error')}
      }else{await this.refresh();}
    }
    async signOut(){
      if(!this.client)return;
      if(this.callbacks?.isBusy?.()){alert('Finish the current edit before signing out.');return;}
      if(this.pending||this.running){
        const ok=await this.flush();
        if(!ok){alert('Your changes have not synced. Export a backup and resolve the sync status before signing out.');return;}
      }
      const {error}=await this.client.auth.signOut({scope:'local'});
      if(error){alert(message(error));return;}this.lock();this.mode('login');
    }
    path(id){
      if(!this.user||!validId(id))throw Error('Invalid attachment or missing login.');
      return this.user.id+'/'+id;
    }
    assertGeneration(expected){if(expected!==this.generation||!this.user)throw Error('Account changed. Please retry in the current account.');}
    async upload(record,expected=this.generation){
      this.assertGeneration(expected);
      if(!record?.blob||record.blob.size>52428800)throw Error('Attachment must be 50 MB or smaller.');
      const {error}=await this.client.storage.from(BUCKET).upload(this.path(record.id),record.blob,{upsert:false,contentType:'application/octet-stream'});
      if(error)throw error;this.assertGeneration(expected);return true;
    }
    async download(id,expected=this.generation){
      this.assertGeneration(expected);
      const {data,error}=await this.client.storage.from(BUCKET).download(this.path(id));
      if(error)throw error;this.assertGeneration(expected);return data;
    }
    removeAfterSave(id){if(validId(id))this.removals.add(id);}
  }
  window.officeFlowCloud = new OfficeFlowCloud();
})();
