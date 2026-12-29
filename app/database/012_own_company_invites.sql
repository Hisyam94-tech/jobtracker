-- DRAFT, user-run only. Requires 008. Run BEFORE publishing the matching frontend.
-- Lets the admin invite a user with no company, so the user creates their own.
-- The all-zero company id means "new company"; the deployed Edge Function accepts it unchanged.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    ALTER TABLE jobtracker_private.jobtracker_user_invites ALTER COLUMN company_id DROP NOT NULL;

    CREATE OR REPLACE FUNCTION public.jobtracker_prepare_user_invite(actor_id uuid, wanted_request_id uuid, wanted_username text, wanted_email text, wanted_name text, wanted_company uuid, wanted_role text)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '1s' AS $fn$
    DECLARE r jobtracker_private.jobtracker_user_invites%ROWTYPE; account record; attempts integer; target uuid;
    BEGIN
        IF NOT jobtracker_private.jobtracker_is_user_admin(actor_id) THEN
            RAISE SQLSTATE '42501' USING MESSAGE='Only the admin account can manage users';
        END IF;
        IF wanted_request_id IS NULL OR wanted_username IS NULL OR wanted_username !~ '^[a-z0-9][a-z0-9._-]{2,31}$'
           OR wanted_username='admin' OR wanted_email IS NULL OR wanted_email <> lower(btrim(wanted_email))
           OR char_length(wanted_email) NOT BETWEEN 3 AND 254 OR wanted_name IS NULL
           OR char_length(btrim(wanted_name)) NOT BETWEEN 1 AND 100 OR wanted_role IS NULL OR wanted_role NOT IN ('staff','admin') THEN
            RAISE SQLSTATE '22023' USING MESSAGE='Invalid account details';
        END IF;
        target := nullif(wanted_company, '00000000-0000-0000-0000-000000000000'::uuid);
        IF wanted_company IS NULL OR (target IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.jobtracker_companies WHERE id=target AND status='active')) THEN
            RAISE SQLSTATE '22023' USING MESSAGE='Choose an active company';
        END IF;
        SELECT * INTO r FROM jobtracker_private.jobtracker_user_invites WHERE request_id=wanted_request_id FOR UPDATE NOWAIT;
        IF NOT FOUND THEN
            SELECT * INTO r FROM jobtracker_private.jobtracker_user_invites WHERE username=wanted_username FOR UPDATE NOWAIT;
        END IF;
        IF r.request_id IS NULL THEN
            SELECT * INTO r FROM jobtracker_private.jobtracker_user_invites WHERE email=wanted_email FOR UPDATE NOWAIT;
        END IF;
        IF r.request_id IS NOT NULL THEN
            IF r.requested_by <> actor_id OR r.username <> wanted_username OR r.email <> wanted_email OR
               r.display_name <> btrim(wanted_name) OR r.company_id IS DISTINCT FROM target OR r.member_role <> wanted_role THEN
                RAISE SQLSTATE '23505' USING MESSAGE='Username or email is already used or reserved with different details';
            END IF;
            IF r.invited_at IS NOT NULL THEN RETURN jsonb_build_object('request_id',r.request_id,'completed',true); END IF;
            IF r.lease_until > statement_timestamp() THEN
                RAISE SQLSTATE '55P03' USING MESSAGE='This invitation is processing. Wait a moment before retrying';
            END IF;
        ELSE
            IF EXISTS (SELECT 1 FROM jobtracker_private.jobtracker_usernames WHERE username=wanted_username) THEN
                RAISE SQLSTATE '23505' USING MESSAGE='Username is already in use';
            END IF;
            IF EXISTS (SELECT 1 FROM auth.users WHERE email=wanted_email AND deleted_at IS NULL) THEN
                RAISE SQLSTATE '23505' USING MESSAGE='Email already belongs to an account';
            END IF;
            SELECT count(*) INTO attempts FROM (SELECT 1 FROM jobtracker_private.jobtracker_user_invites
                WHERE requested_by=actor_id AND created_at > statement_timestamp()-interval '1 minute' LIMIT 10) recent;
            IF attempts >= 10 THEN RAISE SQLSTATE '54000' USING MESSAGE='Wait a minute before adding more users'; END IF;
            INSERT INTO jobtracker_private.jobtracker_user_invites(request_id,username,email,display_name,company_id,member_role,requested_by)
                VALUES(wanted_request_id,wanted_username,wanted_email,btrim(wanted_name),target,wanted_role,actor_id) RETURNING * INTO r;
        END IF;
        -- Recover only an Auth account created by this exact server request.
        -- app_metadata is server-controlled; user_metadata is never trusted.
        SELECT id,raw_app_meta_data,email_confirmed_at INTO account FROM auth.users WHERE email=r.email AND deleted_at IS NULL;
        IF account.id IS NOT NULL AND account.raw_app_meta_data->>'jobtracker_request_id' IS DISTINCT FROM r.request_id::text THEN
            RAISE SQLSTATE '23505' USING MESSAGE='Email already belongs to another account';
        END IF;
        IF r.user_id IS NOT NULL AND r.user_id IS DISTINCT FROM account.id THEN
            RAISE SQLSTATE '22023' USING MESSAGE='The provisioned account is no longer available';
        END IF;
        UPDATE jobtracker_private.jobtracker_user_invites SET lease_token=gen_random_uuid(),lease_until=statement_timestamp()+interval '45 seconds'
            WHERE request_id=r.request_id RETURNING * INTO r;
        RETURN jsonb_build_object('request_id',r.request_id,'lease_token',r.lease_token,'user_id',account.id,
            'provisioned',r.user_id IS NOT NULL,'confirmed',account.email_confirmed_at IS NOT NULL,'completed',false);
    END;
    $fn$;

    CREATE OR REPLACE FUNCTION public.jobtracker_finish_user_invite(actor_id uuid, target_request uuid, token uuid, account_id uuid)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '1s' AS $fn$
    DECLARE r jobtracker_private.jobtracker_user_invites%ROWTYPE;
    BEGIN
        IF NOT jobtracker_private.jobtracker_is_user_admin(actor_id) THEN RAISE SQLSTATE '42501' USING MESSAGE='Only the admin account can manage users'; END IF;
        SELECT * INTO r FROM jobtracker_private.jobtracker_user_invites WHERE request_id=target_request FOR UPDATE NOWAIT;
        IF token IS NULL OR r.request_id IS NULL OR r.requested_by <> actor_id OR r.lease_token IS DISTINCT FROM token OR r.lease_until IS NULL OR r.lease_until <= statement_timestamp() THEN
            RAISE SQLSTATE '42501' USING MESSAGE='Invitation lease expired';
        END IF;
        IF r.user_id IS NOT NULL THEN
            IF r.user_id <> account_id THEN RAISE SQLSTATE '22023' USING MESSAGE='Account does not match'; END IF;
            RETURN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=account_id AND u.email=r.email AND u.deleted_at IS NULL
            AND u.raw_app_meta_data->>'jobtracker_request_id'=r.request_id::text) THEN
            RAISE SQLSTATE '42501' USING MESSAGE='Account does not match this request';
        END IF;
        IF r.company_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobtracker_companies WHERE id=r.company_id AND status='active') THEN
            RAISE SQLSTATE '22023' USING MESSAGE='Company is no longer active';
        END IF;
        INSERT INTO jobtracker_private.jobtracker_usernames(user_id,username) VALUES(account_id,r.username);
        INSERT INTO public.jobtracker_profiles(user_id,display_name) VALUES(account_id,r.display_name)
            ON CONFLICT (user_id) DO UPDATE SET display_name=EXCLUDED.display_name;
        IF r.company_id IS NOT NULL THEN
            INSERT INTO public.jobtracker_company_memberships(company_id,user_id,role,status) VALUES(r.company_id,account_id,r.member_role,'active');
        END IF;
        UPDATE jobtracker_private.jobtracker_user_invites SET user_id=account_id WHERE request_id=r.request_id;
    END;
    $fn$;
END $setup$;

RESET statement_timeout;
