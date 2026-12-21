-- OfficeFlow cloud workspace, one isolated workspace per authenticated user.
-- Apply only to the dedicated OfficeFlow project.
begin;
create table if not exists public.officeflow_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace jsonb not null default '{"version":3,"projects":[],"activeProjectId":null}'::jsonb
    check (jsonb_typeof(workspace) = 'object' and jsonb_typeof(workspace->'projects') = 'array'),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
alter table public.officeflow_workspaces enable row level security;
revoke all on public.officeflow_workspaces from anon, public;
grant select, insert, update on public.officeflow_workspaces to authenticated;
drop policy if exists "Read own workspace" on public.officeflow_workspaces;
create policy "Read own workspace" on public.officeflow_workspaces for select
  to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Create own workspace" on public.officeflow_workspaces;
create policy "Create own workspace" on public.officeflow_workspaces for insert
  to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Update own workspace" on public.officeflow_workspaces;
create policy "Update own workspace" on public.officeflow_workspaces for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Private object bucket. Object names are <authenticated uid>/<attachment id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('officeflow-attachments','officeflow-attachments',false,52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
drop policy if exists "OfficeFlow read own files" on storage.objects;
create policy "OfficeFlow read own files" on storage.objects for select to authenticated
using (bucket_id = 'officeflow-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "OfficeFlow upload own files" on storage.objects;
create policy "OfficeFlow upload own files" on storage.objects for insert to authenticated
with check (bucket_id = 'officeflow-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "OfficeFlow delete own files" on storage.objects;
create policy "OfficeFlow delete own files" on storage.objects for delete to authenticated
using (bucket_id = 'officeflow-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));
commit;
