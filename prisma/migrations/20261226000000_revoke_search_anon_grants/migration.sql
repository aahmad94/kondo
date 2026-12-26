-- Revoke leftover search grants from workstream A7.
-- Safe if the anon/authenticated roles, tables, or functions do not exist.
-- Does not drop the search functions. Do not apply this from the agent;
-- apply on deploy with `npx prisma migrate deploy` after reviewing grants.

DO $$
DECLARE
  role_name text;
  table_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      FOREACH table_name IN ARRAY ARRAY['GPTResponse', 'Bookmark', '_BookmarksToResponses', 'Language']
      LOOP
        IF EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = table_name
        ) THEN
          EXECUTE format('REVOKE SELECT ON TABLE public.%I FROM %I', table_name, role_name);
        END IF;
      END LOOP;
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE
  role_name text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'fuzzy_search_responses'
      AND pg_get_function_identity_arguments(p.oid) = 'search_query text, user_id text, language_code text'
  ) THEN
    REVOKE EXECUTE ON FUNCTION public.fuzzy_search_responses(text, text, text) FROM PUBLIC;
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format(
          'REVOKE EXECUTE ON FUNCTION public.fuzzy_search_responses(text, text, text) FROM %I',
          role_name
        );
      END IF;
    END LOOP;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'ilike_search_responses'
      AND pg_get_function_identity_arguments(p.oid) = 'search_query text, user_id text, language_code text'
  ) THEN
    REVOKE EXECUTE ON FUNCTION public.ilike_search_responses(text, text, text) FROM PUBLIC;
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format(
          'REVOKE EXECUTE ON FUNCTION public.ilike_search_responses(text, text, text) FROM %I',
          role_name
        );
      END IF;
    END LOOP;
  END IF;
END $$;
