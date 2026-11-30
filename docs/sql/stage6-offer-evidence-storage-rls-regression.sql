-- Stage 6 Batch 1: Transaction-rolled-back regression for offer-verifications Storage RLS.
-- Verifies docs/sql/stage6-offer-evidence-storage-rls-proposed.sql against:
-- 1. Active uploader/owner read allowed without hitting nonexistent tables.
-- 2. Business owner can read employee-referenced offer evidence in wow_private.offer_evidence_drafts.
-- 3. Unreferenced offer-verifications key is denied to non-affiliated reviewer (must exist in drafts).
-- 4. Referenced offer-verifications key is allowed to non-affiliated reviewer and denied to affiliated reviewer / viewer / revoked employee / nonowner.
-- Transaction rollback only; leaves zero persistent rows or Storage files.

BEGIN;
SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s';
CREATE TEMP TABLE qa6_oe_actors(label text PRIMARY KEY, uid text) ON COMMIT DROP;
CREATE TEMP TABLE qa6_oe_keys(label text PRIMARY KEY, key text) ON COMMIT DROP;
DO $seed$
DECLARE
  x text := substr(md5(random()::text),1,16);
  u_owner text := 'qa6_oe_own_'||x;
  u_emp text := 'qa6_oe_emp_'||x;
  u_emp2 text := 'qa6_oe_ep2_'||x;
  u_revoked text := 'qa6_oe_rev_'||x;
  u_other text := 'qa6_oe_oth_'||x;
  u_rev text := 'qa6_oe_adm_'||x;
  u_view text := 'qa6_oe_vw_'||x;
  u_conf text := 'qa6_oe_cnf_'||x;
  u_susp_rev text := 'qa6_oe_srv_'||x;
  u_super text := 'qa6_oe_sup_'||x;
  u_super_conf text := 'qa6_oe_sc_'||x;
  biz uuid := gen_random_uuid();
  br uuid := gen_random_uuid();
  mem uuid;
  mem2 uuid;
  off_id uuid;
  ver_id uuid;
  payload jsonb;
  k_attached text;
  k_emp_staged text;
  k_revoked_unattached text;
BEGIN
  INSERT INTO public.users(id,account_status) VALUES
    (u_owner,'active'),(u_emp,'active'),(u_emp2,'active'),(u_revoked,'active'),
    (u_other,'active'),(u_rev,'active'),(u_view,'active'),(u_conf,'active'),(u_susp_rev,'suspended'),(u_super,'active'),(u_super_conf,'active');
  INSERT INTO wow_private.admin_members(user_id,role,is_active) VALUES
    (u_rev,'reviewer',true),(u_view,'viewer',true),(u_conf,'reviewer',true),(u_susp_rev,'reviewer',true),(u_super,'super_admin',true),(u_super_conf,'super_admin',true);
  INSERT INTO public.businesses(id,owner_user_id,name,status,approved_at) VALUES
    (biz,u_owner,'QA6 Offer Evidence Biz','approved',now());
  INSERT INTO public.business_members(business_id,user_id,role,status,revoked_at,can_draft,can_submit,can_pause,can_monitor) VALUES
    (biz,u_owner,'owner','active',NULL,true,true,true,true),
    (biz,u_revoked,'employee','revoked',now(),true,false,false,false),
    (biz,u_conf,'employee','active',NULL,false,false,false,false),
    (biz,u_super_conf,'employee','active',NULL,false,false,false,false);
  INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES
    (biz,u_emp,'employee','active',true,false,false,false) RETURNING id INTO mem;
  INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES
    (biz,u_emp2,'employee','active',true,false,false,false) RETURNING id INTO mem2;
  INSERT INTO public.business_branches(id,business_id,name,city,address_line,status,approved_at) VALUES
    (br,biz,'QA Branch','Aden','QA Addr','approved',now());
  INSERT INTO public.business_member_branches(member_id,business_id,branch_id) VALUES (mem,biz,br),(mem2,biz,br);
  payload := jsonb_build_object(
    'title','QA Draft','offer_kind','product','currency','YER',
    'items',jsonb_build_array(jsonb_build_object('item_type','product','name','QA Item')),
    'branches',jsonb_build_array(br::text)
  );
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u_emp,'role','authenticated')::text,true);
  off_id := public.wow_create_offer(biz);
  ver_id := public.wow_save_offer_draft(off_id,payload);
  k_attached := 'offer-verifications/'||biz::text||'/'||u_emp||'/'||repeat('c',48)||'.pdf';
  k_emp_staged := 'offer-verifications/'||biz::text||'/'||u_emp||'/'||repeat('e',48)||'.pdf';
  k_revoked_unattached := 'offer-verifications/'||biz::text||'/'||u_revoked||'/'||repeat('d',48)||'.pdf';
  INSERT INTO wow_private.offer_evidence_drafts(offer_version_id,offer_id,documents,updated_by_user_id)
    VALUES (ver_id,off_id,jsonb_build_array(jsonb_build_object('storageKey',k_attached)),u_emp);
  INSERT INTO qa6_oe_actors VALUES
    ('owner',u_owner),('employee',u_emp),('other_employee',u_emp2),('revoked',u_revoked),
    ('other',u_other),('reviewer',u_rev),('viewer',u_view),('conflicted',u_conf),('suspended_reviewer',u_susp_rev),('super_admin',u_super),('conflicted_super_admin',u_super_conf);
  INSERT INTO qa6_oe_keys VALUES
    ('attached',k_attached),('emp_staged',k_emp_staged),('revoked_unattached',k_revoked_unattached);
END $seed$;
GRANT SELECT ON qa6_oe_actors,qa6_oe_keys TO authenticated;
SET LOCAL ROLE authenticated;
DO $assert_matrix$
DECLARE rec record; actual_ok boolean; expected_ok boolean;
BEGIN
  FOR rec IN SELECT a.label AS actor, a.uid, k.label AS key_label, k.key FROM qa6_oe_actors a CROSS JOIN qa6_oe_keys k LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',rec.uid,'role','authenticated')::text,true);
    expected_ok := (
      (rec.key_label='attached' AND rec.actor IN ('employee','owner','reviewer','super_admin'))
      OR (rec.key_label='emp_staged' AND rec.actor='employee')
    );
    actual_ok := wow_private.can_read_wow_object('wow-verification-evidence',rec.key);
    IF actual_ok IS DISTINCT FROM expected_ok THEN
      RAISE EXCEPTION 'offer-verifications mismatch actor=% key=% actual=% expected=%',
        rec.actor,rec.key_label,actual_ok,expected_ok;
    END IF;
  END LOOP;
END $assert_matrix$;
RESET ROLE;
SELECT count(*) AS offer_evidence_assertions_checked FROM qa6_oe_actors CROSS JOIN qa6_oe_keys;
ROLLBACK;
