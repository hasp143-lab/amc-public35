-- =============================================================================
-- 01_readonly_function_and_policy_defs.sql
-- PURPOSE: 100% READ-ONLY inspection of existing function definitions,
--          RLS policy expressions, Storage guard expressions, and distinct
--          role/status values (NO names, NO emails, NO secrets, NO mutations).
-- RUN IN : Supabase SQL Editor (Read-Only)
-- =============================================================================

-- 1. Exact SQL definitions of existing SECURITY DEFINER helper functions
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  pg_get_function_result(p.oid) AS return_type,
  p.prosecdef AS is_security_definer,
  pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'can_upload_documents',
    'is_active_officer',
    'is_admin',
    'project_file_allowed'
  )
ORDER BY p.proname;

-- 2. Distinct role text values & active counts (no usernames/full_names/auth UIDs)
SELECT
  role,
  is_active,
  can_upload,
  count(*) AS officer_count
FROM public.officers
GROUP BY role, is_active, can_upload
ORDER BY role;

-- 3. Distinct project status values (no project details)
SELECT
  status,
  count(*) AS project_count
FROM public.projects
GROUP BY status
ORDER BY status;

-- 4. Full USING / WITH CHECK expressions for existing public RLS policies
SELECT
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check AS with_check_expression
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('officers', 'projects', 'documents')
ORDER BY tablename, policyname;

-- 5. Full USING / WITH CHECK expressions for existing Storage RESTRICTIVE guards
SELECT
  policyname,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check AS with_check_expression
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
ORDER BY policyname;
