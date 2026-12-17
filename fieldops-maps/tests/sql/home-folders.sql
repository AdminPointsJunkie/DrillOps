begin;
do $test$
declare
 u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); vid uuid:=gen_random_uuid();
 w uuid; other uuid; m uuid:=gen_random_uuid(); draft uuid:=gen_random_uuid(); outside uuid:=gen_random_uuid();
 f uuid; g uuid; r jsonb; rev bigint; denied boolean:=false;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data)
 values(u,u::text||'@example.test',now(),'{}','{}'),(v,v::text||'@example.test',now(),'{}','{}');
 insert into auth.sessions(id,user_id,created_at,user_agent) values(sid,u,now(),'Desktop'),(vid,v,now(),'Desktop');
 insert into public.workspaces(name,owner_id) values('Folder test',u) returning id into w;
 insert into public.workspaces(name,owner_id) values('Other folder test',u) returning id into other;
 insert into public.workspace_members(workspace_id,user_id,role,status)
 values(w,u,'admin','active'),(other,u,'owner','active'),(w,v,'editor','active');
 insert into public.maps(id,name,owner_id,workspace_id) values(m,'Published',u,w),(draft,'Draft',u,w),(outside,'Other',u,other);
 select draft_revision into rev from public.maps where id=m;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',sid,'role','authenticated')::text,true);
 insert into public.map_releases(id,map_id,version,source_revision,published_by,manifest)
 values(gen_random_uuid(),m,1,rev,u,jsonb_build_object('project',jsonb_build_object('id',m,'name','Published')));
 execute 'set local role authenticated';
 assert not has_table_privilege('authenticated','maps_private.home_folders','select');
 assert not has_table_privilege('authenticated','maps_private.home_folder_maps','insert');
 assert not has_function_privilege('anon','public.fieldmaps_folders(uuid,text,uuid,text,uuid[],uuid[])','execute');
 r:=public.fieldmaps_folders(w,'create',null,'Survey',array[m,draft]);
 f:=(r->0->>'id')::uuid;
 assert jsonb_array_length(r->0->'maps')=2,'initial map assignment';
 r:=public.fieldmaps_folders(w,'create',null,'Undisclosed');
 g:=(r->1->>'id')::uuid;
 assert g<>f;
 begin perform public.fieldmaps_folders(w,'move',g,null,array[outside]);exception when insufficient_privilege then denied:=true;end;
 assert denied,'cross-project move allowed';
 denied:=false;
 begin perform public.fieldmaps_folders(other,'move',f,null,array[outside]);exception when raise_exception then denied:=true;end;
 assert denied,'foreign folder ID accepted';
 denied:=false;
 begin perform public.fieldmaps_folders(w,'create',null,' survey ');exception when raise_exception then denied:=true;end;
 assert denied,'duplicate folder name';
 perform set_config('request.jwt.claim.sub',v::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v,'session_id',vid,'role','authenticated')::text,true);
 assert jsonb_array_length(public.fieldmaps_folders(w))=2,'member cannot see folders';
 assert public.fieldmaps_folders(other)='[]'::jsonb,'unrelated workspace visible';
 denied:=false;
 begin perform public.fieldmaps_folders(w,'move',g,null,array[m]);exception when insufficient_privilege then denied:=true;end;
 assert denied,'editor was able to change folders';
 execute 'reset role';
 update public.workspace_members set role='operator' where user_id=v and workspace_id=w;
 r:=public.fieldmaps_folders(w);
 assert jsonb_array_length(r)=1 and (r->0->'maps')=jsonb_build_array(m),'operator saw draft IDs or empty folders';
 delete from public.workspace_members where user_id=v and workspace_id=w;
 assert public.fieldmaps_folders(w)='[]'::jsonb;
 insert into public.map_shares(map_id,user_id,created_by) values(m,v,u);
 assert public.fieldmaps_folders(w)=r,'individual map grant mismatch';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',sid,'role','authenticated')::text,true);
 r:=public.fieldmaps_folders(w,'edit',g,'Archive',array[m]);
 assert r->0->>'name'='Archive' and r->0->'maps'=jsonb_build_array(m) and r->1->'maps'=jsonb_build_array(draft);
 r:=public.fieldmaps_folders(w,'move',null,null,array[draft]);
 assert r->1->'maps'='[]'::jsonb;
 perform public.fieldmaps_folders(w,'delete',g);
 assert exists(select 1 from public.maps where id=m and draft_revision=rev);
 assert exists(select 1 from public.map_releases where map_id=m);
 assert exists(select 1 from public.map_shares where map_id=m and user_id=v);
 assert not exists(select 1 from maps_private.home_folder_maps where map_id in (m,draft));
end $test$;
select 'shared folder tests passed' as result;
rollback;
