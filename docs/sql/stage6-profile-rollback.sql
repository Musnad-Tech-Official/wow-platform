-- FR-004/008: Development SQL, simulated JWT claims; rollback only.
-- Fresh synthetic fixtures. No signed Clerk, real Storage, permanent grants,
-- billing configuration, concurrent sessions or Production changes.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
CREATE TEMP TABLE qa_profile_state(biz uuid,br uuid,cat uuid,owner_id text,reviewer_id text,viewer_id text,other_id text,offer_id uuid) ON COMMIT DROP;
CREATE TEMP TABLE qa_profile_cases(case_id text PRIMARY KEY) ON COMMIT DROP;
DO $seed$
DECLARE
 t text:=replace(gen_random_uuid()::text,'-','');
 u text:='qa_profile_rollback_owner_'||t;
 r text:='qa_profile_rollback_reviewer_'||t;
 v text:='qa_profile_rollback_viewer_'||t;
 o text:='qa_profile_rollback_other_'||t;
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.users(id,account_status) VALUES(u,'active'),(r,'active'),(v,'active'),(o,'active');
 INSERT INTO wow_private.admin_members(user_id,role,is_active) VALUES(u,'reviewer',true),(r,'reviewer',true),(v,'viewer',true);
 INSERT INTO public.categories(id,slug,name_ar,is_active) VALUES(c,'qa-profile-rollback-'||t,'فئة اختبار مؤقتة',true);
 INSERT INTO public.businesses(id,owner_user_id,name,description,status,approved_at) VALUES(b,u,'QA profile rollback '||t,'Original description','approved',now());
 INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES(b,u,'owner','active',true,true,true,true);
 INSERT INTO public.business_categories(business_id,category_id,is_primary,approved_by_user_id) VALUES(b,c,true,r);
 INSERT INTO public.business_branches(id,business_id,name,city,address_line,status,approved_at) VALUES(br,b,'Original branch','Taiz','Original address','approved',now());
 INSERT INTO qa_profile_state VALUES(b,br,c,u,r,v,o,gen_random_uuid());
END $seed$;
GRANT SELECT ON qa_profile_state TO authenticated,anon;
GRANT SELECT,INSERT ON qa_profile_cases TO authenticated,anon;
SET LOCAL ROLE authenticated;
DO $run$
DECLARE
 s qa_profile_state%ROWTYPE;
 payload jsonb; pub jsonb; projection jsonb; row_data jsonb;
 ver uuid; got uuid; biz_revision uuid; branch_revision uuid; rejected_revision uuid;
BEGIN
 SELECT * INTO STRICT s FROM qa_profile_state;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 got:=public.wow_create_offer_once(s.biz,s.offer_id);
 IF got IS DISTINCT FROM s.offer_id THEN RAISE EXCEPTION 'setup offer identity'; END IF;
 payload:=jsonb_build_object('title','QA profile rollback offer','description','Temporary test','offer_kind','service','category_id',s.cat,'merchant_available_requested',true,
 'final_price','100.00','currency','YER','starts_at',now()-interval '1 hour','ends_at',now()+interval '1 day',
 'terms','Temporary terms','items',jsonb_build_array(jsonb_build_object('item_type','service','name','QA service','quantity','1','unit','hour')),'branches',jsonb_build_array(s.br));
 ver:=public.wow_save_offer_draft(s.offer_id,payload);
 got:=public.wow_submit_offer(s.offer_id);
 IF got IS DISTINCT FROM ver THEN RAISE EXCEPTION 'setup submit'; END IF;
 -- A trial requires an approved discoverable offer. Review before activation.
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 got:=public.wow_admin_decide_offer(ver,'approved',NULL);
 IF got IS DISTINCT FROM ver THEN RAISE EXCEPTION 'setup approval'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 got:=public.wow_activate_business_trial(s.biz);
 IF got IS NULL THEN RAISE EXCEPTION 'setup trial'; END IF;
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'id' IS DISTINCT FROM s.biz::text OR pub->>'description' IS DISTINCT FROM 'Original description' OR pub#>>'{branches,0,address_line}' IS DISTINCT FROM 'Original address' THEN RAISE EXCEPTION 'setup public projection'; END IF;
 INSERT INTO qa_profile_cases VALUES('fresh-public-baseline');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.other_id)::text,true);
 BEGIN PERFORM public.wow_submit_profile_revision(s.biz,NULL,'{"name":"Unauthorized change"}'); RAISE EXCEPTION 'foreign submit allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('unrelated-profile-submit-denied');
 BEGIN PERFORM public.wow_list_my_profile_revisions(s.biz); RAISE EXCEPTION 'foreign list allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('unrelated-profile-list-denied');
 BEGIN PERFORM public.wow_set_business_pause(s.biz,true); RAISE EXCEPTION 'foreign business pause allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('unrelated-business-pause-denied');
 BEGIN PERFORM public.wow_set_branch_pause(s.br,true); RAISE EXCEPTION 'foreign branch pause allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('unrelated-branch-pause-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 BEGIN PERFORM public.wow_submit_profile_revision(s.biz,NULL,'{"status":"approved"}'); RAISE EXCEPTION 'protected field accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('protected-field-denied');
 BEGIN PERFORM public.wow_submit_profile_revision(s.biz,NULL,jsonb_build_object('logo_url','untrusted/invalid.jpg')); RAISE EXCEPTION 'invalid media key accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('invalid-media-key-denied');
 biz_revision:=public.wow_submit_profile_revision(s.biz,NULL,'{"description":"Approved description candidate"}');
 branch_revision:=public.wow_submit_profile_revision(s.biz,s.br,'{"address_line":"Updated branch address"}');
 projection:=public.wow_list_my_profile_revisions(s.biz);
 IF jsonb_array_length(projection)<>2 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projection) x WHERE x->>'id'=biz_revision::text AND x->>'status'='submitted' AND x->'patch'='{"description":"Approved description candidate"}'::jsonb)
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projection) x WHERE x->>'id'=branch_revision::text AND x->>'status'='submitted' AND x->>'branch_id'=s.br::text) THEN RAISE EXCEPTION 'submitted projection'; END IF;
 INSERT INTO qa_profile_cases VALUES('separate-exact-submitted-revisions');
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'description' IS DISTINCT FROM 'Original description' OR pub#>>'{branches,0,address_line}' IS DISTINCT FROM 'Original address' THEN RAISE EXCEPTION 'pending patch leaked'; END IF;
 INSERT INTO qa_profile_cases VALUES('pending-patches-not-public');
 BEGIN PERFORM public.wow_admin_decide_profile_revision(biz_revision,'approved',NULL); RAISE EXCEPTION 'conflicted reviewer allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('conflicted-owner-reviewer-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.viewer_id)::text,true);
 BEGIN PERFORM public.wow_admin_decide_profile_revision(biz_revision,'approved',NULL); RAISE EXCEPTION 'viewer approved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('viewer-decision-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 got:=public.wow_admin_decide_profile_revision(biz_revision,'approved',NULL);
 IF got IS DISTINCT FROM biz_revision THEN RAISE EXCEPTION 'business approval identity'; END IF;
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'description' IS DISTINCT FROM 'Approved description candidate' OR pub#>>'{branches,0,address_line}' IS DISTINCT FROM 'Original address' THEN RAISE EXCEPTION 'business approval changed wrong field'; END IF;
 INSERT INTO qa_profile_cases VALUES('approved-business-patch-only');
 got:=public.wow_admin_decide_profile_revision(branch_revision,'approved',NULL);
 IF got IS DISTINCT FROM branch_revision THEN RAISE EXCEPTION 'branch approval identity'; END IF;
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'description' IS DISTINCT FROM 'Approved description candidate' OR pub#>>'{branches,0,address_line}' IS DISTINCT FROM 'Updated branch address' THEN RAISE EXCEPTION 'branch approval not public'; END IF;
 INSERT INTO qa_profile_cases VALUES('approved-branch-patch-public');
 BEGIN PERFORM public.wow_admin_decide_profile_revision(biz_revision,'rejected','Late duplicate decision'); RAISE EXCEPTION 'duplicate decision accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO qa_profile_cases VALUES('stale-review-denied');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 rejected_revision:=public.wow_submit_profile_revision(s.biz,NULL,'{"description":"Never publish this"}');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 got:=public.wow_admin_decide_profile_revision(rejected_revision,'rejected','Synthetic rejection reason');
 IF got IS DISTINCT FROM rejected_revision THEN RAISE EXCEPTION 'rejection identity'; END IF;
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'description' IS DISTINCT FROM 'Approved description candidate' THEN RAISE EXCEPTION 'rejected patch leaked'; END IF;
 INSERT INTO qa_profile_cases VALUES('rejected-patch-not-public');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 projection:=public.wow_list_my_profile_revisions(s.biz);
 SELECT x INTO STRICT row_data FROM jsonb_array_elements(projection) x WHERE x->>'id'=rejected_revision::text;
 IF row_data->>'status' IS DISTINCT FROM 'rejected' OR row_data->>'review_reason' IS DISTINCT FROM 'Synthetic rejection reason' OR row_data->>'decided_at' IS NULL THEN RAISE EXCEPTION 'owner rejection reason missing'; END IF;
 INSERT INTO qa_profile_cases VALUES('owner-exact-rejection-reason');
 PERFORM public.wow_set_branch_pause(s.br,true);
 IF public.wow_public_get_business(s.biz) IS NOT NULL OR public.wow_public_get_offer(s.offer_id) IS NOT NULL THEN RAISE EXCEPTION 'paused branch exposed'; END IF;
 INSERT INTO qa_profile_cases VALUES('branch-pause-hides-business-offer');
 PERFORM public.wow_set_branch_pause(s.br,false);
 IF public.wow_public_get_offer(s.offer_id) IS NULL THEN RAISE EXCEPTION 'branch resume failed'; END IF;
 INSERT INTO qa_profile_cases VALUES('branch-resume-restores-eligibility');
 PERFORM public.wow_set_business_pause(s.biz,true);
 IF public.wow_public_get_business(s.biz) IS NOT NULL OR public.wow_public_get_offer(s.offer_id) IS NOT NULL THEN RAISE EXCEPTION 'paused business exposed'; END IF;
 INSERT INTO qa_profile_cases VALUES('business-pause-hides-public');
 PERFORM public.wow_set_business_pause(s.biz,false);
 IF public.wow_public_get_business(s.biz)->>'description' IS DISTINCT FROM 'Approved description candidate' OR public.wow_public_get_offer(s.offer_id) IS NULL THEN RAISE EXCEPTION 'business resume failed'; END IF;
 INSERT INTO qa_profile_cases VALUES('business-resume-preserves-approved-profile');
END $run$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
DO $guest$
DECLARE s qa_profile_state%ROWTYPE; pub jsonb;
BEGIN
 SELECT * INTO STRICT s FROM qa_profile_state;
 pub:=public.wow_public_get_business(s.biz);
 IF pub->>'description' IS DISTINCT FROM 'Approved description candidate' OR pub#>>'{branches,0,address_line}' IS DISTINCT FROM 'Updated branch address' THEN RAISE EXCEPTION 'guest profile mismatch'; END IF;
 INSERT INTO qa_profile_cases VALUES('guest-sees-approved-profile-only');
END $guest$;
RESET ROLE;
SELECT count(*) AS passed,array_agg(case_id ORDER BY case_id) AS cases FROM qa_profile_cases;
ROLLBACK;
