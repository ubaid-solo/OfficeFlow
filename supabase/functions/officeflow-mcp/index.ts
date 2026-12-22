import {makeServer} from './server.mjs';
const supabaseUrl=Deno.env.get('SUPABASE_URL');
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const anonKey=Deno.env.get('SUPABASE_ANON_KEY');
if(!supabaseUrl||!serviceKey||!anonKey)throw new Error('Required platform environment is missing.');
Deno.serve(makeServer({supabaseUrl,serviceKey,anonKey}));
