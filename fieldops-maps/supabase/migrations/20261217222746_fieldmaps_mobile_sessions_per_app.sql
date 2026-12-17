-- Preserve the existing newest mobile login. Only an already-current login
-- can become the companion to a subsequent sign-in from the other app.
-- A phone browser continues to occupy the FieldMaps slot, never a third one.
create function maps_private.fieldmaps_fieldops_agent(agent text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(agent,'') ~* '^(FieldCamTracker|FieldOps((%20| )By(%20| )DrillOps)?)/[0-9]';
$$;
revoke all on function maps_private.fieldmaps_fieldops_agent(text) from public,anon,authenticated;

-- Do not call ws_role/drillops_has_app here: both depend on the session check.
-- Only internal callers can query this predicate. It never grants map access.
create function maps_private.fieldmaps_can_pair_sessions(account_id uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from auth.users u join maps_private.drillops_access a on a.user_id=u.id
  where u.id=account_id and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and a.active and 'fieldmaps'=any(a.apps)
    and coalesce(u.raw_app_meta_data->>'fieldmaps_app_only','false')<>'true'
    and coalesce(u.raw_app_meta_data->>'fieldmaps_account_type','')<>'operator'
    and coalesce(u.raw_app_meta_data->>'maps_role','')<>'operator'
    and not exists (
     select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
     where m.user_id=u.id and m.status='active' and w.status='active' and m.role='operator')
    and (exists(select 1 from maps_private.platform_admins p where p.user_id=u.id)
      or exists (
       select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
       where m.user_id=u.id and m.status='active' and w.status='active'
        and m.role in ('owner','admin','editor')))
 );
$$;
revoke all on function maps_private.fieldmaps_can_pair_sessions(uuid) from public,anon,authenticated;

alter table maps_private.fieldmaps_active_sessions
 add column is_fieldops boolean not null default false,
 add column companion_session_id uuid;
-- No search for older sessions, even if the newest session was deleted.
update maps_private.fieldmaps_active_sessions a set is_fieldops=true
from auth.sessions s where s.id=a.session_id and s.user_id=a.user_id
 and maps_private.fieldmaps_fieldops_agent(s.user_agent);

create or replace function maps_private.record_fieldmaps_session() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 fieldops boolean:=maps_private.fieldmaps_fieldops_agent(new.user_agent);
 mobile boolean:=fieldops or maps_private.fieldmaps_mobile_agent(new.user_agent);
 native_app boolean:=maps_private.fieldmaps_native_agent(new.user_agent);
 app_only boolean;
 paired boolean;
begin
 select coalesce(raw_app_meta_data->>'fieldmaps_app_only'='true',false)
 into app_only from auth.users where id=new.user_id;
 insert into maps_private.fieldmaps_session_devices(session_id,is_mobile,is_fieldmaps_native)
 values(new.id,mobile,native_app);
 if mobile and (not app_only or native_app) then
  paired:=maps_private.fieldmaps_can_pair_sessions(new.user_id);
  insert into maps_private.fieldmaps_active_sessions as a(user_id,session_id,signed_in_at,is_fieldops)
  values(new.user_id,new.id,coalesce(new.created_at,clock_timestamp()),fieldops)
  on conflict(user_id) do update set
    companion_session_id=case
      when not paired then null
      when a.is_fieldops<>excluded.is_fieldops then a.session_id
      else a.companion_session_id end,
    session_id=excluded.session_id,is_fieldops=excluded.is_fieldops,signed_in_at=excluded.signed_in_at
  where excluded.signed_in_at>=a.signed_in_at;
 end if;
 return new;
end $$;

create or replace function maps_private.fieldmaps_session_current() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from auth.sessions s
  join maps_private.fieldmaps_session_devices d on d.session_id=s.id
  join auth.users u on u.id=s.user_id
  where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>now())
  and (coalesce(u.raw_app_meta_data->>'fieldmaps_app_only','false')<>'true'
       or (d.is_fieldmaps_native and u.email_confirmed_at is not null))
  and (not d.is_mobile or exists(
   select 1 from maps_private.fieldmaps_active_sessions a
   where a.user_id=s.user_id and
    (a.session_id=s.id or (a.companion_session_id=s.id
      and maps_private.fieldmaps_can_pair_sessions(s.user_id))))));
$$;
