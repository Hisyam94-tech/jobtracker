-- DRAFT, user-run only. Requires 001_identity.sql and 002_jobtracker_business.sql.
-- Review, then run once on a test project, in auto-commit mode.
-- Adds: a payments table, and automatic filling of repair_orders.end_date.
-- Existing rows are not changed.
SET lock_timeout = '1s';
SET statement_timeout = '4s';

DO $setup$ BEGIN
    CREATE TABLE public.jobtracker_payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id uuid NOT NULL REFERENCES public.jobtracker_companies(id) ON DELETE RESTRICT,
        -- RESTRICT: an order with recorded money cannot be deleted by accident.
        order_id uuid NOT NULL REFERENCES public.jobtracker_repair_orders(id) ON DELETE RESTRICT,
        kind text NOT NULL DEFAULT 'payment' CHECK (kind IN ('deposit', 'payment', 'refund')),
        amount numeric(10,2) NOT NULL CHECK (amount > 0 AND amount <= 99999999.99),
        method text NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'card', 'ewallet', 'other')),
        paid_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date,
        note varchar(200),
        created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX jobtracker_payments_order_idx
        ON public.jobtracker_payments (order_id);
    CREATE INDEX jobtracker_payments_company_paid_idx
        ON public.jobtracker_payments (company_id, paid_on, id);

    ALTER TABLE public.jobtracker_payments ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.jobtracker_payments FROM PUBLIC, anon, authenticated;
    -- No UPDATE: a wrong entry is deleted by an owner/admin and entered again.
    GRANT SELECT, DELETE ON public.jobtracker_payments TO authenticated;
    GRANT INSERT (company_id, order_id, kind, amount, method, paid_on, note)
        ON public.jobtracker_payments TO authenticated;
    GRANT ALL ON public.jobtracker_payments TO service_role;

    CREATE POLICY jobtracker_payments_read ON public.jobtracker_payments
        FOR SELECT TO authenticated
        USING (jobtracker_private.is_active_company_member(company_id));
    CREATE POLICY jobtracker_payments_insert ON public.jobtracker_payments
        FOR INSERT TO authenticated
        WITH CHECK (
            jobtracker_private.is_active_company_member(company_id)
            AND EXISTS (
                SELECT 1 FROM public.jobtracker_repair_orders AS o
                WHERE o.id = jobtracker_payments.order_id
                  AND o.company_id = jobtracker_payments.company_id
            )
        );
    CREATE POLICY jobtracker_payments_delete ON public.jobtracker_payments
        FOR DELETE TO authenticated
        USING (jobtracker_private.is_active_company_admin(company_id));

    -- 'Pending-Payment' is treated as work finished, money not yet received.
    CREATE FUNCTION jobtracker_private.set_completion_date()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = ''
    AS $fn$
    BEGIN
        IF NEW.status IN ('completed', 'Pending-Payment') THEN
            IF NEW.end_date IS NULL THEN
                -- GREATEST keeps the existing end_date >= date_received rule.
                NEW.end_date := GREATEST(NEW.date_received,
                    (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date);
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            -- A reopened job loses its old completion date.
            IF OLD.status IN ('completed', 'Pending-Payment') THEN
                NEW.end_date := NULL;
            END IF;
        END IF;
        RETURN NEW;
    END;
    $fn$;
    REVOKE ALL ON FUNCTION jobtracker_private.set_completion_date() FROM PUBLIC, anon, authenticated;

    CREATE TRIGGER jobtracker_orders_completion_date
        BEFORE INSERT OR UPDATE OF status, end_date ON public.jobtracker_repair_orders
        FOR EACH ROW EXECUTE FUNCTION jobtracker_private.set_completion_date();
END $setup$;

RESET statement_timeout;
RESET lock_timeout;
