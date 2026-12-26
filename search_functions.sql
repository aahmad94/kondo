-- Updated search functions with furigana and phonetic support

DROP FUNCTION IF EXISTS fuzzy_search_responses(text,text,text);
CREATE OR REPLACE FUNCTION public.fuzzy_search_responses(
  search_query text,
  user_id text,
  language_code text
) RETURNS TABLE (
  id text,
  content text,
  rank integer,
  createdAt timestamptz,
  isPaused boolean,
  furigana text,
  isFuriganaEnabled boolean,
  isPhoneticEnabled boolean,
  isKanaEnabled boolean,
  bookmarks jsonb,
  note text
) LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  SELECT 
    r.id,
    r.content,
    r.rank,
    r."createdAt"::timestamptz,
    r."isPaused",
    r.furigana,
    r."isFuriganaEnabled",
    r."isPhoneticEnabled",
    r."isKanaEnabled",
    COALESCE(jsonb_object_agg(b.id, b.title) FILTER (WHERE b.id IS NOT NULL), '{}'::jsonb) AS bookmarks,
    r.note
  FROM "GPTResponse" r
  LEFT JOIN "_BookmarksToResponses" btr ON r.id = btr."B"
  LEFT JOIN "Bookmark" b ON btr."A" = b.id
  WHERE r."userId" = user_id
    AND r."languageId" = (
      SELECT l.id FROM "Language" l WHERE code = language_code
    )
    AND to_tsvector('simple', r.content) @@ to_tsquery('simple', search_query)
  GROUP BY r.id, r.content, r.rank, r."createdAt", r."isPaused", r.furigana, r."isFuriganaEnabled", r."isPhoneticEnabled", r."isKanaEnabled", r.note
  ORDER BY ts_rank(to_tsvector('simple', r.content), to_tsquery('simple', search_query)) DESC
  LIMIT 10;
END;
$$;

DROP FUNCTION IF EXISTS ilike_search_responses(text,text,text);
CREATE OR REPLACE FUNCTION ilike_search_responses(
  search_query text,
  user_id text,
  language_code text
) RETURNS TABLE (
  id text,
  content text,
  rank integer,
  createdAt timestamptz,
  isPaused boolean,
  furigana text,
  isFuriganaEnabled boolean,
  isPhoneticEnabled boolean,
  isKanaEnabled boolean,
  bookmarks jsonb,
  note text
) LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  SELECT 
    r.id,
    r.content,
    r.rank,
    r."createdAt"::timestamptz,
    r."isPaused",
    r.furigana,
    r."isFuriganaEnabled",
    r."isPhoneticEnabled",
    r."isKanaEnabled",
    COALESCE(
      jsonb_object_agg(b.id, b.title) FILTER (WHERE b.id IS NOT NULL),
      '{}'::jsonb
    ) AS bookmarks,
    r.note
  FROM "GPTResponse" r
  LEFT JOIN "_BookmarksToResponses" btr ON r.id = btr."B"
  LEFT JOIN "Bookmark" b ON btr."A" = b.id
  WHERE r."userId" = user_id
    AND r."languageId" = (
      SELECT l.id FROM "Language" l WHERE code = language_code
    )
    AND r.content ILIKE '%' || search_query || '%'
  GROUP BY r.id, r.content, r.rank, r."createdAt", r."isPaused", r.furigana, r."isFuriganaEnabled", r."isPhoneticEnabled", r."isKanaEnabled", r.note
  ORDER BY r."createdAt" DESC
  LIMIT 10;
END;
$$;

-- Search now runs server-side through Prisma as the app database role.
-- Do not grant anon/authenticated SELECT on these tables or EXECUTE on
-- these functions. Apply prisma/migrations/20261226000000_revoke_search_anon_grants
-- to remove grants left by earlier versions of this file.

ALTER FUNCTION public.fuzzy_search_responses(search_query text, user_id text, language_code text) OWNER TO postgres;
ALTER FUNCTION public.ilike_search_responses(search_query text, user_id text, language_code text) OWNER TO postgres; 