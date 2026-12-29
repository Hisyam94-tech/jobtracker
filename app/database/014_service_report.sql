-- DRAFT, user-run only. Requires 001-003, 007 and 011. Run BEFORE publishing the matching frontend.
-- Run once, in auto-commit mode. Adds columns and one function, and lets companies pick the
-- service report style. Existing values are not changed.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    ALTER TABLE public.jobtracker_companies
        ADD COLUMN report_details jsonb NOT NULL DEFAULT '{}'::jsonb
            CHECK (jsonb_typeof(report_details) = 'object' AND octet_length(report_details::text) <= 300000);

    ALTER TABLE public.jobtracker_customers
        ADD COLUMN contact_person varchar(100),
        ADD COLUMN contact_phone varchar(40);
    GRANT INSERT (contact_person, contact_phone), UPDATE (contact_person, contact_phone)
        ON public.jobtracker_customers TO authenticated;

    ALTER TABLE public.jobtracker_repair_orders
        ADD COLUMN service jsonb NOT NULL DEFAULT '{}'::jsonb
            CHECK (jsonb_typeof(service) = 'object' AND octet_length(service::text) <= 20000);
    GRANT INSERT (service), UPDATE (service) ON public.jobtracker_repair_orders TO authenticated;

    CREATE FUNCTION public.jobtracker_update_company_report(target_company_id uuid, details jsonb)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $fn$
    BEGIN
        IF NOT jobtracker_private.is_active_company_admin(target_company_id) THEN
            RAISE EXCEPTION 'Company administrator access is required.' USING ERRCODE = '42501';
        END IF;
        UPDATE public.jobtracker_companies SET report_details = details WHERE id = target_company_id;
    END;
    $fn$;
    REVOKE ALL ON FUNCTION public.jobtracker_update_company_report(uuid, jsonb) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.jobtracker_update_company_report(uuid, jsonb) TO authenticated;

    -- Same as 003, with one more supported style.
    CREATE OR REPLACE FUNCTION public.jobtracker_update_company(target_company_id uuid, company_name text, template_key text, expected_updated_at timestamptz)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $fn$
    BEGIN
        IF NOT jobtracker_private.is_active_company_admin(target_company_id) THEN
            RAISE EXCEPTION 'Company administrator access is required.' USING ERRCODE = '42501';
        END IF;
        IF company_name IS NULL OR char_length(btrim(company_name)) NOT BETWEEN 1 AND 150
           OR template_key IS NULL OR template_key NOT IN ('circuitcare_v1', 'modern_v1', 'service_report_v1') THEN
            RAISE EXCEPTION 'Enter a company name and a supported invoice style.' USING ERRCODE = '22023';
        END IF;
        UPDATE public.jobtracker_companies SET name = btrim(company_name), invoice_template = template_key
            WHERE id = target_company_id AND updated_at = expected_updated_at;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Company details changed. Reload before saving.' USING ERRCODE = '40001';
        END IF;
    END;
    $fn$;
END $setup$;

RESET statement_timeout;
RESET lock_timeout;
