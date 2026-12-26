-- =============================================================================
-- 20261218_000_staging_base_dms_bootstrap.down.sql
-- STATUS  : ROLLBACK SCRIPT — STAGING ONLY (NEVER RUN ON PRODUCTION!)
-- PURPOSE : Completely tears down the Staging base DMS bootstrap after
--           migrations 005 -> 004 -> 003 -> 002 -> 001 have been rolled back.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS project_documents_guard_delete ON storage.objects;
DROP POLICY IF EXISTS project_documents_guard_update ON storage.objects;
DROP POLICY IF EXISTS project_documents_guard_insert ON storage.objects;
DROP POLICY IF EXISTS project_documents_select_active_officers ON storage.objects;

DELETE FROM storage.buckets
WHERE id = 'project_documents'
  AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = storage.buckets.id);

DROP POLICY IF EXISTS documents_select_active_officers ON public.documents;
DROP POLICY IF EXISTS projects_update_admin ON public.projects;
DROP POLICY IF EXISTS projects_insert_admin ON public.projects;
DROP POLICY IF EXISTS projects_select_active_officers ON public.projects;
DROP POLICY IF EXISTS officers_admin_update ON public.officers;
DROP POLICY IF EXISTS officers_select_active_officers ON public.officers;

DROP FUNCTION IF EXISTS public.project_file_allowed(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.can_upload_documents();
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.is_active_officer();

DROP TABLE IF EXISTS public.documents;
DROP TABLE IF EXISTS public.projects;
DROP TABLE IF EXISTS public.officers;

COMMIT;
