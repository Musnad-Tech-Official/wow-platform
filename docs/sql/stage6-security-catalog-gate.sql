-- Read-only catalog gate, reviewed baseline of directly exposed definer names.
-- A new or overloaded function requires explicit review; this does not prove RPC authorization.
-- Acceptance requires passed=checks and failed IS NULL.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH definer AS (
 SELECT p.proname::text AS name, p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anon_exec,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS auth_exec
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prosecdef
), public_allow(name) AS (VALUES
 ('wow_public_get_business'),('wow_public_get_offer'),('wow_public_get_offer_media'),
 ('wow_public_list_categories'),('wow_public_search_businesses')
), restricted_allow(name) AS (VALUES
 ('wow_admin_get_offer_review'),('wow_admin_list_categories'),('wow_admin_search_business_categories'),
 ('wow_create_business_with_category'),('wow_delete_draft_branch'),('wow_get_business_representative_draft'),
 ('wow_get_business_verification_draft_evidence'),('wow_get_offer_eligible_categories'),
 ('wow_get_offer_evidence_draft'),('wow_get_offer_review_notes'),
 ('wow_save_business_representative_draft'),('wow_save_business_verification_draft_evidence'),
 ('wow_save_offer_evidence_draft'),('wow_update_business_draft')
), closed_tables AS (
 SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','wow_private') AND c.relkind IN ('r','p') AND c.relrowsecurity
 AND NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid)
), checks AS (
 SELECT 'anon_definer_exact_allowlist' AS test,
   (SELECT array_agg(name ORDER BY name) FROM definer WHERE anon_exec)
   IS NOT DISTINCT FROM (SELECT array_agg(name ORDER BY name) FROM public_allow) AS passed
 UNION ALL SELECT 'authenticated_definer_exact_allowlist',
   (SELECT array_agg(name ORDER BY name) FROM definer WHERE auth_exec)
   IS NOT DISTINCT FROM (SELECT array_agg(name ORDER BY name) FROM (SELECT * FROM public_allow UNION ALL SELECT * FROM restricted_allow) a)
 UNION ALL SELECT 'exposed_definer_fixed_empty_search_path',
   NOT EXISTS(SELECT 1 FROM definer WHERE (anon_exec OR auth_exec) AND NOT coalesce('search_path=""'=ANY(proconfig),false))
 UNION ALL SELECT 'all_public_tables_rls',
   NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity)
 UNION ALL SELECT 'closed_tables_no_direct_client_dml',
   NOT EXISTS(SELECT 1 FROM closed_tables WHERE has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE'))
 UNION ALL SELECT 'private_admin_table_no_client_dml',
   NOT has_table_privilege('anon','wow_private.admin_members','SELECT,INSERT,UPDATE,DELETE') AND NOT has_table_privilege('authenticated','wow_private.admin_members','SELECT,INSERT,UPDATE,DELETE')
 UNION ALL SELECT 'no_public_storage_buckets',NOT EXISTS(SELECT 1 FROM storage.buckets WHERE public)
)
SELECT count(*) AS checks,count(*) FILTER(WHERE passed) AS passed,array_agg(test ORDER BY test) FILTER(WHERE NOT passed) AS failed FROM checks;
ROLLBACK;
