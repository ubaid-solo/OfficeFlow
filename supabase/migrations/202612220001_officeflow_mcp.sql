-- Dedicated authorization records for OfficeFlow's scoped AI connector.
-- No changes to existing workspace records or user credentials.
begin;
create table if not exists public.officeflow_mcp_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  redirect_uris text[] not null,
  token_auth text not null check(token_auth in ('none','client_secret_post','client_secret_basic')),
  secret_hash text,
  created_at timestamptz not null default now()
);
create table if not exists public.officeflow_mcp_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.officeflow_mcp_clients(id) on delete cascade,
  redirect_uri text not null,
  state text not null,
  challenge text not null,
  scope text not null,
  status text not null default 'pending' check(status in ('pending','approved','denied','used')),
  user_id uuid references auth.users(id) on delete cascade,
  code_hash text unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  code_expires_at timestamptz
);
create table if not exists public.officeflow_mcp_grants (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.officeflow_mcp_clients(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null,
  access_hash text not null unique,
  refresh_hash text not null unique,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists officeflow_mcp_grants_owner on public.officeflow_mcp_grants(user_id);
create index if not exists officeflow_mcp_requests_expiry on public.officeflow_mcp_requests(expires_at);
create index if not exists officeflow_mcp_requests_client on public.officeflow_mcp_requests(client_id);
create index if not exists officeflow_mcp_grants_client on public.officeflow_mcp_grants(client_id);
alter table public.officeflow_mcp_clients enable row level security;
alter table public.officeflow_mcp_requests enable row level security;
alter table public.officeflow_mcp_grants enable row level security;
revoke all on public.officeflow_mcp_clients,public.officeflow_mcp_requests,public.officeflow_mcp_grants from public,anon,authenticated;
grant select,insert,update,delete on public.officeflow_mcp_clients,public.officeflow_mcp_requests,public.officeflow_mcp_grants to service_role;
commit;
