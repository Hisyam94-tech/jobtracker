-- DRAFT, user-run only. Requires 001. Run BEFORE publishing the matching frontend.
-- Private storage for profile pictures. Each user can reach only their own folder.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('jobtracker-avatars', 'jobtracker-avatars', false, 1048576, ARRAY['image/jpeg'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

    CREATE POLICY jobtracker_avatars_read ON storage.objects FOR SELECT TO authenticated
        USING (bucket_id = 'jobtracker-avatars' AND split_part(name, '/', 1) = (SELECT auth.uid())::text);
    CREATE POLICY jobtracker_avatars_insert ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'jobtracker-avatars' AND split_part(name, '/', 1) = (SELECT auth.uid())::text
            AND name ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.jpg$');
    CREATE POLICY jobtracker_avatars_delete ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'jobtracker-avatars' AND split_part(name, '/', 1) = (SELECT auth.uid())::text);
END $setup$;

RESET statement_timeout;
