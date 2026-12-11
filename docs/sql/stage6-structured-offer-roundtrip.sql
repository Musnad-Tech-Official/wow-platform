-- WOW-BATCH-01 FR-005/009: deployed SQL/RLS, simulated JWT claims; Development only.
-- All synthetic fixtures and temporary grants roll back. No Clerk, Storage, paid
-- plans, real users, production, or concurrent-session acceptance.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
CREATE TEMP TABLE qa_offer_roundtrip_state(biz uuid,br uuid,cat uuid,owner_id text,other_id text,reviewer_id text,bundle uuid) ON COMMIT DROP;
CREATE TEMP TABLE qa_offer_roundtrip_cases(case_id text PRIMARY KEY) ON COMMIT DROP;
DO $seed$
DECLARE
 t text:=replace(gen_random_uuid()::text,'-','');
 u text:='qa_offer_roundtrip_owner_'||t;
 o text:='qa_offer_roundtrip_other_'||t;
 r text:='qa_offer_roundtrip_reviewer_'||t;
 b uuid:=gen_random_uuid(); br_id uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.users(id,account_status) VALUES(u,'active'),(o,'active'),(r,'active');
 INSERT INTO wow_private.admin_members(user_id,role,is_active) VALUES(r,'reviewer',true);
 INSERT INTO public.categories(id,slug,name_ar,is_active) VALUES(c,'qa-offer-roundtrip-'||t,'فئة اختبار مؤقتة',true);
 INSERT INTO public.businesses(id,owner_user_id,name,status,approved_at) VALUES(b,u,'QA offer roundtrip '||t,'approved',now());
 INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES(b,u,'owner','active',true,true,true,true);
 INSERT INTO public.business_categories(business_id,category_id,is_primary,approved_by_user_id) VALUES(b,c,true,r);
 INSERT INTO public.business_branches(id,business_id,name,city,address_line,status,approved_at) VALUES(br_id,b,'QA branch','Taiz','Temporary transaction only','approved',now());
 INSERT INTO qa_offer_roundtrip_state VALUES(b,br_id,c,u,o,r,gen_random_uuid());
END $seed$;
GRANT SELECT ON qa_offer_roundtrip_state TO authenticated,anon;
GRANT SELECT,INSERT ON qa_offer_roundtrip_cases TO authenticated,anon;
SET LOCAL ROLE authenticated;
DO $run$
DECLARE
 s qa_offer_roundtrip_state%ROWTYPE;
 p jsonb; bad jsonb; k text; req uuid; ver uuid; v1 uuid; v2 uuid; v3 uuid; result_id uuid;
 a_id uuid; b_id uuid; detail jsonb; pub jsonb;
BEGIN
 SELECT * INTO STRICT s FROM qa_offer_roundtrip_state;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 FOREACH k IN ARRAY ARRAY['product','service','clearance','bundle'] LOOP
  req:=CASE WHEN k='bundle' THEN s.bundle ELSE gen_random_uuid() END;
  result_id:=public.wow_create_offer_once(s.biz,req);
  IF result_id IS DISTINCT FROM req THEN RAISE EXCEPTION 'create identity'; END IF;
  p:=jsonb_build_object('title','QA '||k||' roundtrip','description',repeat('a',3500),
   'offer_kind',k,'category_id',s.cat,'is_clearance',k='clearance','merchant_available_requested',true,
   'final_price','100.25','currency','YER','starts_at',now()-interval '1 hour','ends_at',now()+interval '1 day',
   'terms','Temporary synthetic terms','items',jsonb_build_array(jsonb_build_object(
    'item_type',CASE WHEN k='service' THEN 'service' ELSE 'product' END,'name','QA first item',
    'description',repeat('a',2000),'quantity','1.250','unit','piece','brand','QA brand','model','QA model',
    'attributes',jsonb_build_array(jsonb_build_object('name','Warranty','value','One month')))),
   'branches',jsonb_build_array(s.br));
  IF k='bundle' THEN
   p:=jsonb_set(p,'{items}',(p->'items')||jsonb_build_array(jsonb_build_object('item_type','service','name','QA second service',
    'quantity','2.125','unit','hour','attributes',jsonb_build_array(jsonb_build_object('name','Duration','value','Two hours')))));
  END IF;
  ver:=public.wow_save_offer_draft(req,p);
  IF NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=ver AND v.offer_id=req AND v.business_id=s.biz AND v.offer_kind=k
    AND v.is_clearance=(k='clearance') AND v.review_status='draft' AND v.final_price=100.25 AND length(v.description)=3500)
    THEN RAISE EXCEPTION 'draft kind/price/description: %',k; END IF;
  INSERT INTO qa_offer_roundtrip_cases VALUES('draft-kind-'||k);
  IF k='clearance' THEN
   BEGIN
    PERFORM public.wow_submit_offer(req); RAISE EXCEPTION 'clearance submitted without evidence';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   IF NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=ver AND v.review_status='draft' AND v.submitted_at IS NULL)
    THEN RAISE EXCEPTION 'clearance changed'; END IF;
   INSERT INTO qa_offer_roundtrip_cases VALUES('clearance-evidence-denial-atomic');
  END IF;
 END LOOP;
 v1:=ver;
 SELECT id INTO STRICT a_id FROM public.offer_items WHERE offer_version_id=v1 AND sort_order=0;
 SELECT id INTO STRICT b_id FROM public.offer_items WHERE offer_version_id=v1 AND sort_order=1;
 IF NOT EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=a_id AND i.item_type='product' AND i.name='QA first item'
   AND i.quantity=1.250 AND i.unit='piece' AND length(i.description)=2000 AND i.brand='QA brand' AND i.model='QA model')
   OR NOT EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=b_id AND i.item_type='service' AND i.name='QA second service' AND i.quantity=2.125 AND i.unit='hour')
   THEN RAISE EXCEPTION 'structured fields lost'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('two-items-exact-fields');
 IF NOT EXISTS(SELECT 1 FROM public.offer_item_attributes a WHERE a.offer_item_id=a_id AND a.name='Warranty' AND a.value='One month')
   OR NOT EXISTS(SELECT 1 FROM public.offer_item_attributes a WHERE a.offer_item_id=b_id AND a.name='Duration' AND a.value='Two hours')
   THEN RAISE EXCEPTION 'attributes lost'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('two-items-exact-attributes');

 -- Separate mutation and projection statements; a same-statement snapshot
 -- may otherwise still see the old state even after a volatile RPC commits.
 p:=jsonb_set(p,'{items,0,attributes,0,value}',to_jsonb('Two months'::text));
 result_id:=public.wow_save_offer_draft(s.bundle,p);
 IF result_id IS DISTINCT FROM v1
   OR (SELECT i.id FROM public.offer_items i WHERE i.offer_version_id=v1 AND i.sort_order=0) IS DISTINCT FROM a_id
   OR (SELECT i.id FROM public.offer_items i WHERE i.offer_version_id=v1 AND i.sort_order=1) IS DISTINCT FROM b_id
   THEN RAISE EXCEPTION 'draft/item identity changed'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('stable-version-and-item-identities');
 IF NOT EXISTS(SELECT 1 FROM public.offer_item_attributes a WHERE a.offer_item_id=a_id AND a.value='Two months')
   OR NOT EXISTS(SELECT 1 FROM public.offer_item_attributes a WHERE a.offer_item_id=b_id AND a.value='Two hours')
   THEN RAISE EXCEPTION 'attribute edit lost unrelated data'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('attribute-edit-preserves-other-item');

 bad:=jsonb_set(jsonb_set(jsonb_set(p,'{title}',to_jsonb('MUST NOT COMMIT'::text)),'{items,0,name}',to_jsonb('MUST NOT COMMIT'::text)),'{items,1,quantity}',to_jsonb('0'::text));
 BEGIN
  PERFORM public.wow_save_offer_draft(s.bundle,bad); RAISE EXCEPTION 'invalid quantity accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=v1 AND v.title='QA bundle roundtrip')
   OR NOT EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=a_id AND i.name='QA first item')
   OR NOT EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=b_id AND i.quantity=2.125)
   OR NOT EXISTS(SELECT 1 FROM public.offer_item_attributes a WHERE a.offer_item_id=a_id AND a.value='Two months')
   THEN RAISE EXCEPTION 'invalid multi-item save was not atomic'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('invalid-multi-item-save-atomic');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.other_id)::text,true);
 IF EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=v1) OR EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=a_id) THEN RAISE EXCEPTION 'unrelated read'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('unrelated-reader-denied');
 BEGIN
  PERFORM public.wow_save_offer_draft(s.bundle,p); RAISE EXCEPTION 'unrelated write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO qa_offer_roundtrip_cases VALUES('unrelated-writer-denied');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 IF public.wow_save_offer_evidence_draft(s.bundle,'[]'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'empty evidence save'; END IF;
 result_id:=public.wow_submit_offer(s.bundle);
 IF result_id IS DISTINCT FROM v1 OR NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=v1 AND v.review_status='pending' AND v.submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'submit identity or pending projection'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('submit-exact-version-pending');
 BEGIN
  PERFORM public.wow_submit_offer(s.bundle); RAISE EXCEPTION 'duplicate submit accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT count(*) FROM public.offer_versions v WHERE v.offer_id=s.bundle)<>1 THEN RAISE EXCEPTION 'duplicate created version'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('duplicate-submit-no-new-version');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 detail:=public.wow_admin_get_offer_review(v1);
 IF (detail#>>'{version,id}') IS DISTINCT FROM v1::text OR (detail#>>'{version,review_status}') IS DISTINCT FROM 'pending'
   OR jsonb_array_length(detail->'items') IS DISTINCT FROM 2 OR (detail#>>'{items,0,attributes,0,value}') IS DISTINCT FROM 'Two months'
   OR (detail#>>'{items,1,name}') IS DISTINCT FROM 'QA second service' THEN RAISE EXCEPTION 'reviewer structured projection'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('reviewer-exact-structured-projection');
 result_id:=public.wow_admin_decide_offer(v1,'needs_info','QA synthetic clarification required');
 detail:=public.wow_admin_get_offer_review(v1);
 IF result_id IS DISTINCT FROM v1 OR (detail#>>'{version,review_status}') IS DISTINCT FROM 'rejected' OR (detail#>>'{reviews,0,decision}') IS DISTINCT FROM 'needs_info'
   OR (detail#>>'{reviews,0,reason}') IS DISTINCT FROM 'QA synthetic clarification required' THEN RAISE EXCEPTION 'needs info history'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('needs-info-rejected-version-history');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 p:=jsonb_set(p,'{title}',to_jsonb('QA bundle revision 2'::text));
 v2:=public.wow_save_offer_draft(s.bundle,p);
 IF v2=v1 OR NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=v2 AND v.version_no=2 AND v.review_status='draft')
   OR NOT EXISTS(SELECT 1 FROM public.offer_versions v WHERE v.id=v1 AND v.version_no=1 AND v.title='QA bundle roundtrip' AND v.review_status='rejected')
   OR NOT EXISTS(SELECT 1 FROM public.offer_items i WHERE i.id=a_id AND i.name='QA first item') THEN RAISE EXCEPTION 'rejected history changed'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('new-draft-preserves-rejected-history');
 result_id:=public.wow_submit_offer(s.bundle);
 IF result_id IS DISTINCT FROM v2 THEN RAISE EXCEPTION 'resubmit identity'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('resubmit-exact-new-version');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 result_id:=public.wow_admin_decide_offer(v2,'approved',NULL);
 detail:=public.wow_admin_get_offer_review(v2);
 IF result_id IS DISTINCT FROM v2 OR (detail#>>'{offer,current_version_id}') IS DISTINCT FROM v2::text OR (detail#>>'{version,review_status}') IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'approval pointer'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('approved-pointer-exact');
 IF public.wow_public_get_offer(s.bundle) IS NOT NULL THEN RAISE EXCEPTION 'approval bypassed entitlement'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('approved-without-entitlement-not-public');

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.owner_id)::text,true);
 result_id:=public.wow_activate_business_trial(s.biz);
 IF result_id IS NULL OR (public.wow_get_business_billing(s.biz)->>'has_publication_entitlement') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'trial entitlement'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('synthetic-trial-publication-entitlement');
 pub:=public.wow_public_get_offer(s.bundle);
 IF (pub->>'title') IS DISTINCT FROM 'QA bundle revision 2' OR (pub->>'offer_kind') IS DISTINCT FROM 'bundle'
   OR jsonb_array_length(pub->'items') IS DISTINCT FROM 2 OR (pub#>>'{items,0,attributes,0,value}') IS DISTINCT FROM 'Two months'
   OR (pub#>>'{items,1,quantity}')::numeric IS DISTINCT FROM 2.125::numeric THEN RAISE EXCEPTION 'public structured projection'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('public-structured-bundle-exact');

 p:=jsonb_set(p,'{title}',to_jsonb('QA bundle revision 3 private'::text));
 v3:=public.wow_save_offer_draft(s.bundle,p);
 result_id:=public.wow_submit_offer(s.bundle);
 IF v3 IN(v1,v2) OR result_id IS DISTINCT FROM v3 THEN RAISE EXCEPTION 'third revision identity'; END IF;
 IF (public.wow_public_get_offer(s.bundle)->>'title') IS DISTINCT FROM 'QA bundle revision 2' THEN RAISE EXCEPTION 'pending revision replaced public content'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('pending-revision-keeps-approved-public');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',s.reviewer_id)::text,true);
 result_id:=public.wow_admin_decide_offer(v3,'rejected','QA synthetic rejection reason');
 detail:=public.wow_admin_get_offer_review(v3);
 IF result_id IS DISTINCT FROM v3 OR (detail#>>'{version,review_status}') IS DISTINCT FROM 'rejected' OR (detail#>>'{offer,current_version_id}') IS DISTINCT FROM v2::text OR (detail#>>'{reviews,0,decision}') IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'rejection pointer/history'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('rejected-revision-keeps-approved-pointer');
END $run$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
DO $guest$
DECLARE s qa_offer_roundtrip_state%ROWTYPE; pub jsonb;
BEGIN
 SELECT * INTO STRICT s FROM qa_offer_roundtrip_state;
 pub:=public.wow_public_get_offer(s.bundle);
 IF (pub->>'title') IS DISTINCT FROM 'QA bundle revision 2' OR (pub->>'business_id') IS DISTINCT FROM s.biz::text OR jsonb_array_length(pub->'items') IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'guest approved projection mismatch'; END IF;
 INSERT INTO qa_offer_roundtrip_cases VALUES('guest-rejected-revision-not-public');
END $guest$;
RESET ROLE;
SELECT count(*) AS passed,array_agg(case_id ORDER BY case_id) AS cases FROM qa_offer_roundtrip_cases;
ROLLBACK;
