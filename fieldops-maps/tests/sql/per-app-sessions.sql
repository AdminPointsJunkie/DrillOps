-- Synthetic accounts only. No published projects, notifications or permanent writes.
begin;
do $test$
declare
 u uuid:=gen_random_uuid(); w uuid; other uuid;
 maps1 uuid:=gen_random_uuid(); maps2 uuid:=gen_random_uuid();
 ops1 uuid:=gen_random_uuid(); ops2 uuid:=gen_random_uuid();
 desktop uuid:=gen_random_uuid(); extra uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data)
  values(u,u::text||'@example.test',now(),'{}','{}');
 insert into public.workspaces(name,owner_id) values('Pairing test',u) returning id into w;
 insert into public.workspace_members(workspace_id,user_id,role,status) values(w,u,'editor','active');
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert maps_private.fieldmaps_can_pair_sessions(u),'authorised editor was excluded';
 assert not has_function_privilege('authenticated','maps_private.fieldmaps_can_pair_sessions(uuid)','execute');
 insert into auth.sessions(id,user_id,created_at,user_agent) values
  (maps1,u,now()-interval '10 minutes','FieldMaps%20By%20DrillOps/34 CFNetwork'),
  (ops1,u,now()-interval '9 minutes','FieldCamTracker/79 CFNetwork'),
  (desktop,u,now()-interval '8 minutes','Mozilla/5.0 Windows desktop');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',maps1,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'FieldOps evicted FieldMaps';
 assert maps_private.drillops_has_app('fieldmaps'),'companion lost its entitlement';
 update auth.sessions set user_agent='FieldCamTracker/80' where id=maps1;
 insert into auth.sessions(id,user_id,created_at,user_agent) values(maps2,u,now()-interval '7 minutes','FieldMaps By DrillOps/35');
 assert not public.fieldmaps_session_current(),'older FieldMaps login survived';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',ops1,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'FieldMaps evicted FieldOps';
 insert into auth.sessions(id,user_id,created_at,user_agent) values(ops2,u,now()-interval '6 minutes','FieldCamTracker/80');
 assert not public.fieldmaps_session_current(),'older FieldOps login survived';
 insert into auth.sessions(id,user_id,created_at,user_agent) values(extra,u,now()-interval '25 minutes','FieldCamTracker/70');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',maps2,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'second FieldMaps sign-in not retained';
 update public.workspace_members set role='operator' where user_id=u and workspace_id=w;
 assert not public.fieldmaps_session_current(),'operator received a companion';
 update public.workspace_members set role='admin' where user_id=u and workspace_id=w;
 assert maps_private.fieldmaps_can_pair_sessions(u),'admin excluded';
 insert into public.workspaces(name,owner_id) values('Pairing test second workspace',u) returning id into other;
 insert into public.workspace_members(workspace_id,user_id,role,status) values(other,u,'operator','active');
 assert not maps_private.fieldmaps_can_pair_sessions(u),'mixed operator bypass';
 update public.workspace_members set status='suspended' where user_id=u and workspace_id=other;
 update auth.users set raw_app_meta_data=raw_app_meta_data||'{"fieldmaps_account_type":"operator"}'::jsonb where id=u;
 assert not public.fieldmaps_session_current(),'operator with admin role retained both apps';
 update auth.users set raw_app_meta_data=raw_app_meta_data-'fieldmaps_account_type' where id=u;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',ops2,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'second FieldOps login lost';
 delete from auth.sessions where id=ops2;
 assert not public.fieldmaps_session_current(),'deleted session valid';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',ops1,'role','authenticated')::text,true);
 assert not public.fieldmaps_session_current(),'logout reactivated an old login';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',maps2,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'logout affected the other app';
 update auth.sessions set not_after=now()-interval '1 second' where id=maps2;
 assert not public.fieldmaps_session_current(),'expired companion accepted';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',desktop,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'desktop sign-in displaced';
 update public.workspace_members set role='operator' where user_id=u and workspace_id=w;
 maps1:=gen_random_uuid();ops1:=gen_random_uuid();
 insert into auth.sessions(id,user_id,created_at,user_agent) values
  (maps1,u,now()-interval '2 minutes','FieldMaps%20By%20DrillOps/34'),
  (ops1,u,now()-interval '1 minute','FieldCamTracker/79');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',maps1,'role','authenticated')::text,true);
 assert not public.fieldmaps_session_current(),'operator sign-in did not replace previous app';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'session_id',ops1,'role','authenticated')::text,true);
 assert public.fieldmaps_session_current(),'operator latest sign-in lost';
end $test$;
select 'per-app session tests passed' as result;
rollback;
