-- Stage 6 Batch 1: Transaction-rolled-back regression for business_representative_drafts conflict guard.
-- Run inside Development AFTER applying docs/sql/stage6-rep-drafts-conflict-guard-proposed.sql (or within a combined test BEGIN/ROLLBACK).
-- Verifies owner & non-affiliated reviewer CAN read representative KYC drafts while employee, viewer,
-- nonowner, suspended reviewer, and conflicted (affiliated) reviewer are DENIED in both RLS SELECT and RPC.

BEGIN;
SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s';
CREATE TEMP TABLE qa6_rep_actors(label text PRIMARY KEY, uid text) ON COMMIT DROP;
CREATE TEMP TABLE qa6_rep_target(biz uuid PRIMARY KEY) ON COMMIT DROP;
DO $seed$
DECLARE
  x text := substr(md5(random()::text),1,16);
  u_owner text := 'qa6_rep_own_'||x;
  u_emp text := 'qa6_rep_emp_'||x;
  u_other text := 'qa6_rep_oth_'||x;
  u_rev text := 'qa6_rep_rev_'||x;
  u_view text := 'qa6_rep_vw_'||x;
  u_conf text := 'qa6_rep_cnf_'||x;
  u_susp text := 'qa6_rep_sus_'||x;
  u_super text := 'qa6_rep_sup_'||x;
  u_super_conf text := 'qa6_rep_sc_'||x;
  biz uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.users(id,account_status) VALUES
    (u_owner,'active'),(u_emp,'active'),(u_other,'active'),
    (u_rev,'active'),(u_view,'active'),(u_conf,'active'),(u_susp,'suspended'),(u_super,'active'),(u_super_conf,'active');
  INSERT INTO wow_private.admin_members(user_id,role,is_active) VALUES
    (u_rev,'reviewer',true),(u_view,'viewer',true),(u_conf,'reviewer',true),(u_susp,'reviewer',true),(u_super,'super_admin',true),(u_super_conf,'super_admin',true);
  INSERT INTO public.businesses(id,owner_user_id,name,status) VALUES
    (biz,u_owner,'QA6 Rep Draft Biz','draft');
  INSERT INTO public.business_members(business_id,user_id,role,status,can_draft,can_submit,can_pause,can_monitor) VALUES
    (biz,u_owner,'owner','active',true,true,true,true),
    (biz,u_emp,'employee','active',true,false,false,false),
    (biz,u_conf,'employee','active',false,false,false,false),
    (biz,u_super_conf,'employee','active',false,false,false,false);
  INSERT INTO public.business_representative_drafts(business_id,name,role,updated_by_user_id) VALUES
    (biz,'QA Representative Name','owner',u_owner);
  INSERT INTO qa6_rep_actors VALUES
    ('owner',u_owner),('employee',u_emp),('other',u_other),
    ('reviewer',u_rev),('viewer',u_view),('conflicted',u_conf),('suspended',u_susp),('super_admin',u_super),('conflicted_super_admin',u_super_conf);
  INSERT INTO qa6_rep_target VALUES (biz);
END $seed$;
GRANT SELECT ON qa6_rep_actors,qa6_rep_target TO authenticated;
SET LOCAL ROLE authenticated;
DO $verify$
DECLARE
  rec record;
  v_biz uuid;
  rls_count integer;
  rpc_res jsonb;
  rpc_ok boolean;
  expected_ok boolean;
BEGIN
  SELECT biz INTO v_biz FROM qa6_rep_target;
  FOR rec IN SELECT label, uid FROM qa6_rep_actors LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',rec.uid,'role','authenticated')::text,true);
    expected_ok := rec.label IN ('owner','reviewer','super_admin');
    SELECT count(*) INTO rls_count FROM public.business_representative_drafts WHERE business_id=v_biz;
    IF (rls_count=1) IS DISTINCT FROM expected_ok THEN
      RAISE EXCEPTION 'representative draft RLS mismatch actor=% rls_count=% expected=%',
        rec.label,rls_count,expected_ok;
    END IF;
    BEGIN
      rpc_res := public.wow_get_business_representative_draft(v_biz);
      rpc_ok := (rpc_res->>'business_id') = v_biz::text;
    EXCEPTION WHEN insufficient_privilege THEN
      rpc_ok := false;
    END;
    IF rpc_ok IS DISTINCT FROM expected_ok THEN
      RAISE EXCEPTION 'representative draft RPC mismatch actor=% rpc_ok=% expected=%',
        rec.label,rpc_ok,expected_ok;
    END IF;
  END LOOP;
END $verify$;
RESET ROLE;
SELECT count(*) AS rep_draft_role_cases_checked FROM qa6_rep_actors;
ROLLBACK;
