-- Stage 6 Batch 1: Complete transaction-only SQL acceptance suite (Sections B, C, D).
-- Requires temporary restricted SQL execution in Development AFTER testing and applying:
--   1. docs/sql/stage6-offer-evidence-storage-rls-proposed.sql
--   2. docs/sql/stage6-rep-drafts-conflict-guard-proposed.sql
-- Pure BEGIN ... ROLLBACK transaction; leaves zero persistent rows, plans, grants or Storage objects.
-- Uses direct $seed$ fixture creation (like stage6a-w08-cross-role-regression.sql) so no storage.objects
-- rows or physical binaries are mutated, then drops to SET LOCAL ROLE authenticated to test RPC/RLS boundaries.

BEGIN;
SET LOCAL statement_timeout='45s';
SET LOCAL lock_timeout='5s';

CREATE TEMP TABLE qa6_b1_cases(case_id text PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE qa6_b1_state(
  biz_a uuid, biz_b uuid, br_a1 uuid, br_a2 uuid, br_b1 uuid, cat_id uuid,
  u_own_a text, u_own_b text, u_emp_br1 text, u_emp_unassigned text,
  u_emp_zero text, u_emp_revoked text, u_cust_1 text, u_cust_2 text,
  u_viewer text, u_reviewer text, u_conflict text, u_super text, u_suspended text,
  offer_a uuid, ver_a uuid, offer_b_pending uuid, ver_b_pending uuid,
  verif_pending uuid, complaint_id uuid, payment_id uuid
) ON COMMIT DROP;

DO $seed$
DECLARE
  x text := substr(md5(random()::text),1,14);
  u_own_a text := 'qa6_b1_oa_'||x;
  u_own_b text := 'qa6_b1_ob_'||x;
  u_emp_br1 text := 'qa6_b1_e1_'||x;
  u_emp_un text := 'qa6_b1_eu_'||x;
  u_emp_zero text := 'qa6_b1_ez_'||x;
  u_emp_rev text := 'qa6_b1_er_'||x;
  u_cust_1 text := 'qa6_b1_c1_'||x;
  u_cust_2 text := 'qa6_b1_c2_'||x;
  u_viewer text := 'qa6_b1_vw_'||x;
  u_reviewer text := 'qa6_b1_rv_'||x;
  u_conflict text := 'qa6_b1_cf_'||x;
  u_super text := 'qa6_b1_sa_'||x;
  u_susp text := 'qa6_b1_su_'||x;
  cat_id uuid := gen_random_uuid();
  biz_a uuid := gen_random_uuid();
  biz_b uuid := gen_random_uuid();
  br_a1 uuid := gen_random_uuid();
  br_a2 uuid := gen_random_uuid();
  br_b1 uuid := gen_random_uuid();
  verif_pending uuid := gen_random_uuid();
  off_a uuid := gen_random_uuid();
  ver_a uuid := gen_random_uuid();
  off_b_pending uuid := gen_random_uuid();
  ver_b_pending uuid := gen_random_uuid();
  sub_id uuid;
  pay_id uuid;
  cid uuid;
  k_offer_verif text;
BEGIN
  INSERT INTO public.users(id,account_status) VALUES
    (u_own_a,'active'),(u_own_b,'active'),(u_emp_br1,'active'),(u_emp_un,'active'),
    (u_emp_zero,'active'),(u_emp_rev,'active'),(u_cust_1,'active'),(u_cust_2,'active'),
    (u_viewer,'active'),(u_reviewer,'active'),(u_conflict,'active'),(u_super,'active'),(u_susp,'suspended');

  INSERT INTO wow_private.admin_members(user_id,role,is_active) VALUES
    (u_viewer,'viewer',true),
    (u_reviewer,'reviewer',true),
    (u_conflict,'reviewer',true),
    (u_super,'super_admin',true);

  -- Super admin creates an active test category & configures non-financial BASIC plan.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u_super,'role','authenticated')::text,true);
  cat_id := public.wow_admin_upsert_category(NULL,'qa6-b1-'||x,'فئة اختبار دفعة ١','Stage6 B1 Test',NULL,10,true);
  PERFORM public.wow_admin_configure_subscription_plan(
    'BASIC', 5000.00, 'YER', 30, jsonb_build_object('max_offers',10), true
  );

  -- Seed two approved businesses (A & B) and branches without creating storage.objects rows.
  INSERT INTO public.businesses(id,owner_user_id,name,status,approved_at) VALUES
    (biz_a,u_own_a,'QA6 Batch1 Biz A','approved',now()),
    (biz_b,u_own_b,'QA6 Batch1 Biz B','approved',now());
  INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES
    (biz_a,u_own_a,'owner','active',true,true,true,true),
    (biz_b,u_own_b,'owner','active',true,true,true,true);
  INSERT INTO public.business_categories(business_id,category_id,is_primary,approved_by_user_id) VALUES
    (biz_a,cat_id,true,u_reviewer),
    (biz_b,cat_id,true,u_reviewer);
  INSERT INTO public.business_branches(id,business_id,name,city,address_line,status,approved_at) VALUES
    (br_a1,biz_a,'Branch A1','Aden','QA Street 1 Aden','approved',now()),
    (br_a2,biz_a,'Branch A2','Aden','QA Street 2 Aden','pending_review',NULL),
    (br_b1,biz_b,'Branch B1','Sanaa','QA Street 3 Sanaa','approved',now());
  INSERT INTO public.business_representative_drafts(business_id,name,role,updated_by_user_id) VALUES
    (biz_a,'QA Rep Name A','owner',u_own_a);
  INSERT INTO public.business_verifications(id,business_id,branch_id,request_type,status,requested_by_user_id,evidence_refs) VALUES
    (verif_pending,biz_a,br_a2,'branch_addition','submitted',u_own_a,
     jsonb_build_array('business-verifications/'||biz_a::text||'/'||u_own_a||'/'||repeat('a',48)||'.pdf'));

  -- Owner A grants employee permissions via approved app RPC and grants/revokes emp_rev.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u_own_a,'role','authenticated')::text,true);
  PERFORM public.wow_set_employee_access(biz_a,u_emp_br1,'grant',jsonb_build_object('can_draft',true,'can_submit',true,'can_pause',false,'can_monitor',true),ARRAY[br_a1]);
  PERFORM public.wow_set_employee_access(biz_a,u_emp_un,'grant',jsonb_build_object('can_draft',true,'can_submit',false,'can_pause',false,'can_monitor',false),ARRAY[br_a2]);
  PERFORM public.wow_set_employee_access(biz_a,u_emp_zero,'grant',jsonb_build_object('can_draft',false,'can_submit',false,'can_pause',false,'can_monitor',false),ARRAY[br_a1]);
  PERFORM public.wow_set_employee_access(biz_a,u_emp_rev,'grant',jsonb_build_object('can_draft',true,'can_submit',true,'can_pause',true,'can_monitor',true),ARRAY[br_a1]);
  PERFORM public.wow_set_employee_access(biz_a,u_emp_rev,'revoke',NULL,NULL);
  -- Conflicted reviewer holds active employee membership on biz_a.
  PERFORM public.wow_set_employee_access(biz_a,u_conflict,'grant',jsonb_build_object('can_draft',false,'can_submit',false,'can_pause',false,'can_monitor',false),ARRAY[br_a1]);

  -- Seed published offer A (owned by emp_br1) + pending offer on biz_a (for conflict review denial test) + offer evidence ref.
  INSERT INTO public.offers(id,business_id,created_by_user_id,status,merchant_available) VALUES
    (off_a,biz_a,u_emp_br1,'draft',true),
    (off_b_pending,biz_a,u_emp_br1,'pending',true);
  INSERT INTO public.offer_versions(id,business_id,offer_id,version_no,title,offer_kind,final_price,currency,starts_at,ends_at,review_status,created_by_user_id,category_id) VALUES
    (ver_a,biz_a,off_a,1,'QA6 Valid Offer','product',75,'YER',now()-interval '1 hour',now()+interval '5 days','draft',u_emp_br1,cat_id),
    (ver_b_pending,biz_a,off_b_pending,1,'QA6 Pending Conflict Offer','product',50,'YER',now()-interval '1 hour',now()+interval '5 days','draft',u_emp_br1,cat_id);
  INSERT INTO public.offer_branches(business_id,offer_version_id,branch_id) VALUES
    (biz_a,ver_a,br_a1),
    (biz_a,ver_b_pending,br_a1);
  UPDATE public.offer_versions SET review_status='pending',submitted_at=now()-interval '2 hours' WHERE id IN (ver_a,ver_b_pending);
  UPDATE public.offer_versions SET review_status='approved',approved_at=now()-interval '1 hour' WHERE id=ver_a;
  UPDATE public.offers SET current_version_id=ver_a,status='active' WHERE id=off_a;
  k_offer_verif := 'offer-verifications/'||biz_a::text||'/'||u_emp_br1||'/'||repeat('c',48)||'.pdf';
  INSERT INTO wow_private.offer_evidence_drafts(offer_version_id,offer_id,documents,updated_by_user_id) VALUES
    (ver_a,off_a,jsonb_build_array(jsonb_build_object('storageKey',k_offer_verif,'name','proof.pdf','size',142,'mimeType','application/pdf','isPrimaryRequirement',true)),u_emp_br1);

  -- Owner A activates trial entitlement so W00 public discovery exposes off_a.
  PERFORM public.wow_activate_business_trial(biz_a);

  -- Owner B tests paid subscription request & submission without file proof (proof_key IS NULL).
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u_own_b,'role','authenticated')::text,true);
  sub_id := public.wow_request_paid_subscription(biz_b,'BASIC');
  pay_id := public.wow_submit_subscription_payment(sub_id,'bank_transfer','QA-TX-0001');

  -- Customer 1 submits rating + complaint on published offer.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u_cust_1,'role','authenticated')::text,true);
  PERFORM public.wow_rate_offer(off_a,'matches',5::smallint);
  cid := public.wow_submit_complaint(off_a,'price_mismatch','Confidential customer complaint description',ver_a,br_a1,NULL,'[]'::jsonb);

  INSERT INTO qa6_b1_state VALUES(
    biz_a,biz_b,br_a1,br_a2,br_b1,cat_id,
    u_own_a,u_own_b,u_emp_br1,u_emp_un,u_emp_zero,u_emp_rev,u_cust_1,u_cust_2,
    u_viewer,u_reviewer,u_conflict,u_super,u_susp,
    off_a,ver_a,off_b_pending,ver_b_pending,verif_pending,cid,pay_id
  );
END $seed$;

GRANT SELECT ON qa6_b1_state TO authenticated;
GRANT SELECT,INSERT ON qa6_b1_cases TO authenticated;

SET LOCAL ROLE authenticated;
DO $verify$
DECLARE
  s qa6_b1_state%ROWTYPE;
  d jsonb;
  k_biz_img text;
  k_off_img text;
  k_off_verif text;
  k_cmp_ev text;
BEGIN
  SELECT * INTO s FROM qa6_b1_state;
  k_biz_img := s.biz_a::text||'/'||s.u_own_a||'/'||repeat('1',48)||'.jpg';
  k_off_img := s.biz_a::text||'/'||s.ver_a::text||'/'||s.u_emp_br1||'/'||repeat('2',48)||'.jpg';
  k_off_verif := 'offer-verifications/'||s.biz_a::text||'/'||s.u_emp_br1||'/'||repeat('c',48)||'.pdf';
  k_cmp_ev := 'complaints/'||s.u_cust_1||'/'||s.complaint_id::text||'/'||repeat('3',48)||'.pdf';

  -- W00: Public discovery includes active trial business A & excludes non-entitled business B.
  PERFORM set_config('request.jwt.claims','{}'::text,true);
  d := public.wow_public_get_offer(s.offer_a);
  IF d IS NULL OR d->>'id' IS DISTINCT FROM s.offer_a::text THEN RAISE EXCEPTION 'W00 offer invisible after trial'; END IF;
  IF public.wow_public_get_business(s.biz_b) IS NOT NULL THEN RAISE EXCEPTION 'unentitled business B exposed in W00'; END IF;
  INSERT INTO qa6_b1_cases VALUES('w00-public-offer-visible-and-unentitled-hidden');

  -- Conflicted reviewer denied across offer decision, branch verification decision, complaint update, rep draft & storage.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_conflict,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.wow_admin_decide_offer(s.ver_b_pending,'rejected','Conflict test decision');
    RAISE EXCEPTION 'conflicted reviewer decided offer';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.wow_admin_decide_business_verification_checked(s.verif_pending,'rejected','Conflict branch decision',NULL,NULL);
    RAISE EXCEPTION 'conflicted reviewer decided verification';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.wow_admin_update_complaint(s.complaint_id,'investigating','Conflict test note',NULL);
    RAISE EXCEPTION 'conflicted reviewer updated complaint';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.wow_get_business_representative_draft(s.biz_a);
    RAISE EXCEPTION 'conflicted reviewer read rep draft';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF wow_private.can_read_wow_object('wow-verification-evidence',k_off_verif) THEN
    RAISE EXCEPTION 'conflicted reviewer read offer evidence';
  END IF;
  INSERT INTO qa6_b1_cases VALUES('conflict-of-interest-denials');

  -- Viewer denied admin write/read on sensitive review paths.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_viewer,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.wow_admin_decide_subscription_payment(s.payment_id,true,'Viewer payment approval attempt');
    RAISE EXCEPTION 'viewer decided subscription payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF wow_private.can_read_wow_object('wow-business-media',k_biz_img) THEN
    RAISE EXCEPTION 'viewer read business staging media';
  END IF;
  INSERT INTO qa6_b1_cases VALUES('viewer-write-and-media-denied');

  -- Revoked employee & unassigned employee denied draft/offer/storage access.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_emp_revoked,'role','authenticated')::text,true);
  IF wow_private.can_read_wow_object('wow-offer-media',k_off_img) THEN RAISE EXCEPTION 'revoked employee read offer media'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_emp_unassigned,'role','authenticated')::text,true);
  IF wow_private.can_read_wow_object('wow-verification-evidence',k_off_verif) THEN RAISE EXCEPTION 'other employee read offer verification'; END IF;
  INSERT INTO qa6_b1_cases VALUES('employee-revocation-and-branch-isolation');

  -- Suspended user denied.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_suspended,'role','authenticated')::text,true);
  IF wow_private.can_read_wow_object('wow-business-media',k_biz_img) THEN RAISE EXCEPTION 'suspended user read storage'; END IF;
  INSERT INTO qa6_b1_cases VALUES('suspended-actor-denied');

  -- Super admin verifies paid subscription cleanly while proof_key remains NULL.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_super,'role','authenticated')::text,true);
  PERFORM public.wow_admin_decide_subscription_payment(s.payment_id,true,'Verified synthetic bank transfer in QA rollback');
  INSERT INTO qa6_b1_cases VALUES('super-admin-billing-decision-verified');

  -- Independent reviewer reads referenced offer evidence; owner reads employee offer evidence; reserved bucket stays denied.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_reviewer,'role','authenticated')::text,true);
  IF NOT wow_private.can_read_wow_object('wow-verification-evidence',k_off_verif) THEN
    RAISE EXCEPTION 'independent reviewer denied attached offer evidence';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_own_a,'role','authenticated')::text,true);
  IF NOT wow_private.can_read_wow_object('wow-verification-evidence',k_off_verif) THEN
    RAISE EXCEPTION 'owner denied referenced offer evidence';
  END IF;
  IF NOT wow_private.can_upload_wow_object('wow-business-media',k_biz_img) THEN
    RAISE EXCEPTION 'owner denied business image upload';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s.u_cust_1,'role','authenticated')::text,true);
  IF NOT wow_private.can_upload_wow_object('wow-complaint-evidence',k_cmp_ev) THEN
    RAISE EXCEPTION 'customer denied own complaint evidence upload';
  END IF;
  IF wow_private.can_upload_wow_object('wow-payment-proofs','payment-proofs/'||s.biz_a::text||'/'||s.u_own_a||'/'||repeat('4',48)||'.pdf') THEN
    RAISE EXCEPTION 'reserved payment proofs allowed upload';
  END IF;
  INSERT INTO qa6_b1_cases VALUES('writable-and-reserved-bucket-helpers');
END $verify$;
RESET ROLE;

SELECT count(*) AS stage6_batch1_cases_passed FROM qa6_b1_cases;
ROLLBACK;
