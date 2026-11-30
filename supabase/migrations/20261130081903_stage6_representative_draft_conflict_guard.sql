-- Applied Development 2026-11-30; verified transaction tests; owner waived full backup prerequisite for Development only.
-- Fixes conflict-of-interest gap discovered during Stage 6 Phase A SQL audit:
-- Both public.business_representative_drafts RLS policy and public.wow_get_business_representative_draft(uuid)
-- allowed wow_private.has_admin_permission(true) without excluding active business members.
-- An affiliated reviewer/admin who is an active member of a business could read owner representative KYC drafts.
-- Rollback companion: docs/sql/stage6-rep-drafts-conflict-guard-rollback.sql
-- Regression companion: docs/sql/stage6-rep-drafts-conflict-guard-regression.sql

DROP POLICY IF EXISTS "business_representative_drafts_owner_select"
  ON "public"."business_representative_drafts";

CREATE POLICY "business_representative_drafts_owner_select"
  ON "public"."business_representative_drafts"
  FOR SELECT
  TO authenticated
  USING (
    wow_private.is_business_owner("business_id")
    OR (
      wow_private.has_admin_permission(true)
      AND NOT wow_private.is_business_member("business_id")
    )
  );

CREATE OR REPLACE FUNCTION public.wow_get_business_representative_draft(p_business_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor TEXT := (SELECT auth.jwt() ->> 'sub');
  v_result jsonb;
BEGIN
  IF (SELECT auth.jwt() ->> 'role') IS DISTINCT FROM 'authenticated'
     OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (
    wow_private.is_business_owner(p_business_id)
    OR (
      wow_private.has_admin_permission(true)
      AND NOT wow_private.is_business_member(p_business_id)
    )
  ) THEN
    RAISE EXCEPTION 'Access denied'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'business_id', d.business_id,
    'name', d.name,
    'role', d.role,
    'evidence_storage_key', d.evidence_storage_key,
    'evidence_file_name', d.evidence_file_name,
    'evidence_file_size', d.evidence_file_size,
    'evidence_content_type', d.evidence_content_type,
    'updated_at', d.updated_at
  ) INTO v_result
  FROM public.business_representative_drafts d
  WHERE d.business_id = p_business_id;

  RETURN v_result;
END;
$function$;
