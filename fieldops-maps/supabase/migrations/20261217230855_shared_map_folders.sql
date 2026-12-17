-- Organisation only. No map or release record changes when folders change.
create table maps_private.home_folders(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 100 and name=btrim(name))
);
create unique index home_folder_names on maps_private.home_folders(workspace_id,lower(name));
create table maps_private.home_folder_maps(
 map_id uuid primary key references public.maps(id) on delete cascade,
 folder_id uuid not null references maps_private.home_folders(id) on delete cascade
);
create index home_folder_maps_folder on maps_private.home_folder_maps(folder_id);
alter table maps_private.home_folders enable row level security;
alter table maps_private.home_folder_maps enable row level security;
revoke all on maps_private.home_folders,maps_private.home_folder_maps from public,anon,authenticated;

-- Members see the same map set as the home page. Never reveal names or counts
-- of folders that contain only inaccessible maps to a published-map viewer.
create function maps_private.home_folder_action(
 p_workspace uuid,p_action text,p_folder uuid,p_name text,p_maps uuid[],p_remove uuid[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 viewer_role text;
 target uuid:=p_folder;
 ids uuid[]:=coalesce(p_maps,'{}');
 removed uuid[]:=coalesce(p_remove,'{}');
begin
 if auth.uid() is null or p_workspace is null or not maps_private.drillops_has_app('fieldmaps') then
  raise exception 'Sign in to FieldMaps first' using errcode='42501';
 end if;
 viewer_role:=maps_private.ws_role(p_workspace);
 if p_action is distinct from 'list' then
  if not maps_private.ws_manage(p_workspace) or not exists(
   select 1 from public.workspaces w where w.id=p_workspace and w.status='active'
  ) then raise exception 'Project admin access required' using errcode='42501';end if;
  if p_action is null or p_action not in ('create','edit','move','delete') then raise exception 'Unknown folder action';end if;
  if p_action in ('edit','delete') or (p_action='move' and target is not null) then
   perform 1 from maps_private.home_folders where id=target and workspace_id=p_workspace for update;
   if not found then raise exception 'Folder unavailable. Refresh the map list.';end if;
  end if;
  if exists(select 1 from unnest(ids||removed) x where not exists(
   select 1 from public.maps m where m.id=x and m.workspace_id=p_workspace
  )) then raise exception 'Select maps in this project only' using errcode='42501';end if;
  if p_action in ('create','edit') then
   if nullif(btrim(p_name),'') is null or char_length(btrim(p_name))>100 then raise exception 'Use a folder name of 1 to 100 characters.';end if;
   if p_action='create' then
    insert into maps_private.home_folders(workspace_id,name) values(p_workspace,btrim(p_name)) returning id into target;
   else
    update maps_private.home_folders set name=btrim(p_name) where id=target;
    delete from maps_private.home_folder_maps where folder_id=target and map_id=any(removed);
   end if;
  end if;
  if p_action='delete' then
   delete from maps_private.home_folders where id=target;
  elsif target is null then
   delete from maps_private.home_folder_maps fm using maps_private.home_folders f
   where fm.folder_id=f.id and f.workspace_id=p_workspace and fm.map_id=any(ids);
  else
   insert into maps_private.home_folder_maps(map_id,folder_id)
    select distinct x,target from unnest(ids) x order by x
    on conflict(map_id) do update set folder_id=excluded.folder_id;
  end if;
 end if;
 return (
  with folders as (
   select f.id,f.name,coalesce(array_agg(m.id order by m.id) filter(where m.id is not null),'{}'::uuid[]) as maps
   from maps_private.home_folders f
   left join maps_private.home_folder_maps fm on fm.folder_id=f.id
   left join public.maps m on m.id=fm.map_id and m.workspace_id=f.workspace_id
    and (viewer_role in ('owner','admin','editor') or (
     maps_private.ws_project(m.id,true) and exists(select 1 from public.map_releases r where r.map_id=m.id)))
   where f.workspace_id=p_workspace
   group by f.id
  )
  select coalesce(jsonb_agg(to_jsonb(folders) order by lower(name)),'[]'::jsonb)
  from folders where viewer_role in ('owner','admin','editor') or cardinality(maps)>0
 );
exception when unique_violation then raise exception 'That folder name is already in use in this project.';
end $$;
revoke all on function maps_private.home_folder_action(uuid,text,uuid,text,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function maps_private.home_folder_action(uuid,text,uuid,text,uuid[],uuid[]) to authenticated;
create function public.fieldmaps_folders(
 p_workspace uuid,p_action text default 'list',p_folder uuid default null,p_name text default null,
 p_maps uuid[] default '{}',p_remove uuid[] default '{}'
) returns jsonb language sql security invoker set search_path='' as $$
 select maps_private.home_folder_action(p_workspace,p_action,p_folder,p_name,p_maps,p_remove);
$$;
revoke all on function public.fieldmaps_folders(uuid,text,uuid,text,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.fieldmaps_folders(uuid,text,uuid,text,uuid[],uuid[]) to authenticated;
