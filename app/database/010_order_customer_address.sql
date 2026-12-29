-- DRAFT, user-run only. Requires 002 and 007. Run BEFORE publishing the matching frontend.
-- Run once, in auto-commit mode. Existing rows are not changed.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    -- Lets an order reference a customer of the same company only.
    ALTER TABLE public.jobtracker_customers
        ADD CONSTRAINT jobtracker_customers_company_id_key UNIQUE (company_id, id);
    ALTER TABLE public.jobtracker_repair_orders
        ADD COLUMN customer_id uuid,
        ADD COLUMN customer_address varchar(1000),
        ADD CONSTRAINT jobtracker_orders_customer_fk FOREIGN KEY (company_id, customer_id)
            REFERENCES public.jobtracker_customers (company_id, id);
    GRANT INSERT (customer_id, customer_address), UPDATE (customer_id, customer_address)
        ON public.jobtracker_repair_orders TO authenticated;

    -- The return columns change, so the function has to be dropped and recreated.
    DROP FUNCTION public.jobtracker_customer_suggestions(uuid, text, text);
    CREATE FUNCTION public.jobtracker_customer_suggestions(target_company_id uuid, search_field text, search_text text)
    RETURNS TABLE(id uuid, customer_name text, phone text, email text, address text)
    LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $fn$
    DECLARE prefix text;
    BEGIN
        IF search_field IS NULL OR search_field NOT IN ('customer_name','phone') THEN
            RAISE EXCEPTION 'Unsupported customer suggestion field';
        END IF;
        IF search_text IS NULL OR char_length(btrim(search_text)) < 2 OR char_length(search_text) > 100 THEN RETURN; END IF;
        prefix := replace(replace(replace(lower(btrim(search_text)), chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%';
        RETURN QUERY EXECUTE format('SELECT c.id,c.customer_name::text,c.phone::text,c.email::text,c.address::text
            FROM public.jobtracker_customers c WHERE c.company_id = $1 AND lower(c.%I) LIKE $2
            ORDER BY c.created_at DESC,c.id DESC LIMIT 20', search_field)
            USING target_company_id,prefix;
    END;
    $fn$;
    REVOKE ALL ON FUNCTION public.jobtracker_customer_suggestions(uuid,text,text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.jobtracker_customer_suggestions(uuid,text,text) TO authenticated;
END $setup$;

RESET statement_timeout;
RESET lock_timeout;
