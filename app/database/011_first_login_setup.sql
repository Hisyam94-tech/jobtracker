-- DRAFT, user-run only. Requires 001 and 003. Run BEFORE publishing the matching frontend.
-- Run once, in auto-commit mode. Adds columns and two functions; existing values are not changed.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    ALTER TABLE public.jobtracker_companies
        ADD COLUMN phone varchar(40),
        ADD COLUMN email varchar(254),
        ADD COLUMN address varchar(1000);
    -- Empty until the user has seen the first-login screen.
    ALTER TABLE public.jobtracker_profiles ADD COLUMN setup_completed_at timestamptz;

    CREATE FUNCTION public.jobtracker_complete_setup(full_name text, contact_phone text)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $fn$
    DECLARE caller uuid := auth.uid();
    BEGIN
        IF caller IS NULL THEN
            RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501';
        END IF;
        IF full_name IS NULL OR char_length(btrim(full_name)) NOT BETWEEN 1 AND 100
           OR char_length(contact_phone) > 40 THEN
            RAISE EXCEPTION 'Enter your name and a phone number of up to 40 characters.' USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.jobtracker_profiles (user_id, display_name, phone, setup_completed_at)
            VALUES (caller, btrim(full_name), nullif(btrim(contact_phone), ''), now())
            ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name,
                phone = EXCLUDED.phone, setup_completed_at = EXCLUDED.setup_completed_at;
    END;
    $fn$;
    REVOKE ALL ON FUNCTION public.jobtracker_complete_setup(text, text) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.jobtracker_complete_setup(text, text) TO authenticated;

    CREATE FUNCTION public.jobtracker_update_company_contact(target_company_id uuid, contact_phone text, contact_email text, contact_address text)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $fn$
    BEGIN
        IF NOT jobtracker_private.is_active_company_admin(target_company_id) THEN
            RAISE EXCEPTION 'Company administrator access is required.' USING ERRCODE = '42501';
        END IF;
        UPDATE public.jobtracker_companies SET phone = nullif(btrim(contact_phone), ''),
            email = nullif(btrim(contact_email), ''), address = nullif(btrim(contact_address), '')
            WHERE id = target_company_id;
    END;
    $fn$;
    REVOKE ALL ON FUNCTION public.jobtracker_update_company_contact(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.jobtracker_update_company_contact(uuid, text, text, text) TO authenticated;
END $setup$;

RESET statement_timeout;
