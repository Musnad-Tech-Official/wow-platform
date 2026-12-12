-- FR-006 / W05: deployed Development SQL, simulated JWTs, transaction rollback.
-- No Clerk, concurrent sessions, real users, permanent role activation or Production.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
CREATE TEMP TABLE qa_team_state(biz uuid,other_biz uuid,br uuid,br2 uuid,foreign_br uuid,cat uuid,owner_id text,other_id text,employee_id text) ON COMMIT DROP;
CREATE TEMP TABLE qa_team_cases(case_id text PRIMARY KEY) ON COMMIT DROP;
DO $seed$
DECLARE
 t text:=replace(gen_random_uuid()::text,'-','');
 u text:='qa_team_rollback_owner_'||t;
 o text:='qa_team_rollback_other_'||t;
 e text:='qa_team_rollback_employee_'||t;
 b uuid:=gen_random_uuid(); ob uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); br2 uuid:=gen_random_uuid(); fb uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.users(id,account_status) VALUES(u,'active'),(o,'active'),(e,'active');
 INSERT INTO public.categories(id,slug,name_ar,is_active) VALUES(c,'qa-team-rollback-'||t,'فئة اختبار مؤقتة',true);
 INSERT INTO public.businesses(id,owner_user_id,name,status,approved_at) VALUES(b,u,'QA team rollback '||t,'approved',now()),(ob,o,'QA team rollback foreign '||t,'approved',now());
 INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES(b,u,'owner','active',true,true,true,true),(ob,o,'owner','active',true,true,true,true);
 INSERT INTO public.business_categories(business_id,category_id,is_primary,approved_by_user_id) VALUES(b,c,true,u);
 INSERT INTO public.business_branches(id,business_id,name,city,address_line,status,approved_at) VALUES
 (br,b,'QA assigned','Taiz','Temporary transaction only','approved',now()),
 (br2,b,'QA unassigned','Taiz','Temporary transaction only','approved',now()),
 (fb,ob,'QA foreign','Taiz','Temporary transaction only','approved',now());
 INSERT INTO qa_team_state VALUES(b,ob,br,br2,fb,c,u,o,e);
END $seed$;
GRANT SELECT ON qa_team_state TO authenticated;
GRANT SELECT,INSERT ON qa_team_cases TO authenticated;
SET LOCAL ROLE authenticated;
DO $run$
DECLARE
 s qa_team_state%ROWTYPE;
 p jsonb:='{"can_draft":true,"can_submit":false,"can_pause":false,"can_monitor":true}';
 monitor jsonb:='{"can_draft":false,"can_submit":false,"can_pause":false,"can_monitor":true}';
 zero jsonb:='{"can_draft":false,"can_submit":false,"can_pause":false,"can_monitor":false}';
 member uuid; got uuid; offer_id uuid:=gen_random_uuid(); version_id uuid; payload jsonb; row_data jsonb; projection jsonb;
BEGIN
 SELECT * INTO STRICT s FROM qa_team_state;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.employee_id)::text,true);
 IF public.wow_merchant_list_accessible_businesses() <> '[]'::jsonb THEN RAISE EXCEPTION 'pregrant access'; END IF;
 INSERT INTO qa_team_cases VALUES('pregrant-no-business');
 BEGIN PERFORM public.wow_create_offer_once(s.biz,offer_id); RAISE EXCEPTION 'pregrant create allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('pregrant-create-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.other_id)::text,true);
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'grant',p,ARRAY[s.br]); RAISE EXCEPTION 'foreign grant allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('foreign-owner-grant-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'grant',p,ARRAY[s.foreign_br]); RAISE EXCEPTION 'cross branch grant allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('cross-business-branch-denied');
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'grant','{"can_draft":true}'::jsonb,ARRAY[s.br]); RAISE EXCEPTION 'partial permission allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('explicit-four-permission-contract');
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'grant',p,ARRAY[s.br,s.br]); RAISE EXCEPTION 'duplicate branch allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('duplicate-branch-denied');
 member:=public.wow_set_employee_access(s.biz,s.employee_id,'grant',p,ARRAY[s.br]);
 SELECT x INTO STRICT row_data FROM jsonb_array_elements(public.wow_list_business_team(s.biz)) x WHERE x->>'user_id'=s.employee_id;
 IF member IS NULL OR row_data->>'id' IS DISTINCT FROM member::text OR row_data->>'status' IS DISTINCT FROM 'active' OR NOT row_data @> p OR row_data->'branch_ids' IS DISTINCT FROM jsonb_build_array(s.br) THEN RAISE EXCEPTION 'grant projection'; END IF;
 INSERT INTO qa_team_cases VALUES('grant-exact-permissions-and-branch');
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'grant',p,ARRAY[s.br]); RAISE EXCEPTION 'duplicate grant allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('duplicate-grant-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.employee_id)::text,true);
 projection:=public.wow_merchant_list_accessible_businesses();
 IF jsonb_array_length(projection)<>1 OR projection#>>'{0,id}' IS DISTINCT FROM s.biz::text OR projection#>>'{0,owner_user_id}' IS DISTINCT FROM '' THEN RAISE EXCEPTION 'employee business scope'; END IF;
 INSERT INTO qa_team_cases VALUES('assigned-business-only');
 BEGIN PERFORM public.wow_list_business_team(s.biz); RAISE EXCEPTION 'employee team allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('employee-team-denied');
 BEGIN PERFORM public.wow_get_business_billing(s.biz); RAISE EXCEPTION 'employee billing allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('employee-billing-denied');
 got:=public.wow_create_offer_once(s.biz,offer_id);
 IF got IS DISTINCT FROM offer_id OR public.wow_create_offer_once(s.biz,offer_id) IS DISTINCT FROM offer_id THEN RAISE EXCEPTION 'employee create identity'; END IF;
 INSERT INTO qa_team_cases VALUES('employee-create-idempotent');
 payload:=jsonb_build_object('title','QA employee draft','description','Temporary employee test','offer_kind','service','category_id',s.cat,
  'final_price','100.00','currency','YER','starts_at',now()-interval '1 hour','ends_at',now()+interval '1 day',
  'terms','Temporary synthetic terms','items',jsonb_build_array(jsonb_build_object('item_type','service','name','QA service','quantity','1.250','unit','hour')),'branches',jsonb_build_array(s.br));
 version_id:=public.wow_save_offer_draft(offer_id,payload);
 got:=public.wow_save_offer_draft(offer_id,payload);
 IF version_id IS NULL OR got IS DISTINCT FROM version_id THEN RAISE EXCEPTION 'employee draft identity'; END IF;
 INSERT INTO qa_team_cases VALUES('employee-save-idempotent');
 BEGIN PERFORM public.wow_save_offer_draft(offer_id,jsonb_set(payload,'{branches}',jsonb_build_array(s.br2))); RAISE EXCEPTION 'unassigned branch write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('same-business-unassigned-branch-denied');
 BEGIN PERFORM public.wow_save_offer_draft(offer_id,jsonb_set(payload,'{branches}',jsonb_build_array(s.foreign_br))); RAISE EXCEPTION 'foreign branch write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('foreign-branch-draft-denied');
 BEGIN PERFORM public.wow_submit_offer(offer_id); RAISE EXCEPTION 'employee submit allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('employee-submit-denied');
 BEGIN PERFORM public.wow_set_offer_availability(offer_id,false,true); RAISE EXCEPTION 'employee pause allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('employee-pause-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 got:=public.wow_set_employee_access(s.biz,s.employee_id,'update',monitor,ARRAY[s.br]);
 SELECT x INTO STRICT row_data FROM jsonb_array_elements(public.wow_list_business_team(s.biz)) x WHERE x->>'user_id'=s.employee_id;
 IF got IS DISTINCT FROM member OR NOT row_data @> monitor OR row_data->>'status' IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'monitor update projection'; END IF;
 INSERT INTO qa_team_cases VALUES('monitor-only-update-stable-member');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.employee_id)::text,true);
 projection:=public.wow_merchant_list_accessible_businesses();
 IF jsonb_array_length(projection)<>1 OR projection#>>'{0,id}' IS DISTINCT FROM s.biz::text THEN RAISE EXCEPTION 'monitor read lost'; END IF;
 INSERT INTO qa_team_cases VALUES('monitor-retains-read');
 BEGIN PERFORM public.wow_create_offer_once(s.biz,gen_random_uuid()); RAISE EXCEPTION 'monitor create allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('monitor-create-denied');
 BEGIN PERFORM public.wow_save_offer_draft(offer_id,payload); RAISE EXCEPTION 'monitor save allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('monitor-save-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 got:=public.wow_set_employee_access(s.biz,s.employee_id,'update',zero,ARRAY[s.br]);
 SELECT x INTO STRICT row_data FROM jsonb_array_elements(public.wow_list_business_team(s.biz)) x WHERE x->>'user_id'=s.employee_id;
 IF got IS DISTINCT FROM member OR NOT row_data @> zero OR row_data->>'status' IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'zero permission projection'; END IF;
 INSERT INTO qa_team_cases VALUES('zero-permission-active-membership');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.employee_id)::text,true);
 IF public.wow_merchant_list_accessible_businesses() <> '[]'::jsonb THEN RAISE EXCEPTION 'zero permissions access'; END IF;
 INSERT INTO qa_team_cases VALUES('zero-permission-no-access');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 got:=public.wow_set_employee_access(s.biz,s.employee_id,'revoke',NULL,NULL);
 SELECT x INTO STRICT row_data FROM jsonb_array_elements(public.wow_list_business_team(s.biz)) x WHERE x->>'user_id'=s.employee_id;
 IF got IS DISTINCT FROM member OR row_data->>'status' IS DISTINCT FROM 'revoked' OR NOT row_data @> zero OR row_data->'branch_ids' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'revoke projection'; END IF;
 INSERT INTO qa_team_cases VALUES('revoke-clears-permissions-branches');
 BEGIN PERFORM public.wow_set_employee_access(s.biz,s.employee_id,'revoke',NULL,NULL); RAISE EXCEPTION 'duplicate revoke accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('duplicate-revoke-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.employee_id)::text,true);
 IF public.wow_merchant_list_accessible_businesses() <> '[]'::jsonb THEN RAISE EXCEPTION 'revoked access'; END IF;
 INSERT INTO qa_team_cases VALUES('revoked-no-access');
 BEGIN PERFORM public.wow_create_offer_once(s.biz,gen_random_uuid()); RAISE EXCEPTION 'revoked create allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('revoked-create-denied');
 BEGIN PERFORM public.wow_save_offer_draft(offer_id,payload); RAISE EXCEPTION 'revoked save allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_team_cases VALUES('revoked-save-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 IF NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=version_id AND v.review_status='draft' AND v.title='QA employee draft') THEN RAISE EXCEPTION 'owner draft altered'; END IF;
 INSERT INTO qa_team_cases VALUES('owner-retains-original-draft');
END $run$;
RESET ROLE;
SELECT count(*) AS passed,array_agg(case_id ORDER BY case_id) AS cases FROM qa_team_cases;
ROLLBACK;
