BEGIN;

DO $$
DECLARE
  weeks_table oid := to_regclass('public.weeks');
  orders_table oid := to_regclass('public.orders');
BEGIN
  IF weeks_table IS NULL OR orders_table IS NULL THEN
    RAISE EXCEPTION 'Create public.weeks and public.orders before enabling order submission';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = weeks_table)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = orders_table)
  THEN
    RAISE EXCEPTION 'Enable the existing team-member RLS policies before enabling order submission';
  END IF;

  IF to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Create the existing public.is_admin() authorization function before enabling admin resubmission';
  END IF;
END;
$$;

ALTER TABLE public.weeks
  ADD COLUMN IF NOT EXISTS orders_submitted_at timestamptz;

DO $$
DECLARE
  column_type text;
  column_nullable text;
BEGIN
  SELECT data_type, is_nullable
  INTO column_type, column_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'weeks'
    AND column_name = 'orders_submitted_at';

  IF column_type IS DISTINCT FROM 'timestamp with time zone'
    OR column_nullable IS DISTINCT FROM 'YES'
  THEN
    RAISE EXCEPTION 'public.weeks.orders_submitted_at must be a nullable timestamptz column';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_week_submission_reopen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.orders_submitted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Submitted orders cannot be deleted'
        USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.orders_submitted_at IS NOT NULL
    AND NEW.orders_submitted_at IS DISTINCT FROM OLD.orders_submitted_at
  THEN
    IF NEW.orders_submitted_at IS NULL OR NOT COALESCE(public.is_admin(), false) THEN
      RAISE EXCEPTION 'Submitted orders cannot be reopened'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_order_changes_after_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  week_ids uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    week_ids := ARRAY[NEW.week_id];
  ELSIF TG_OP = 'DELETE' THEN
    week_ids := ARRAY[OLD.week_id];
  ELSE
    week_ids := ARRAY[OLD.week_id, NEW.week_id];
  END IF;

  PERFORM 1
  FROM public.weeks AS week
  WHERE week.id = ANY(week_ids)
  ORDER BY week.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.weeks AS week
    WHERE week.id = ANY(week_ids)
      AND week.orders_submitted_at IS NOT NULL
      AND NOT COALESCE(public.is_admin(), false)
  ) THEN
    RAISE EXCEPTION 'Orders for this week have been submitted'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  existing_trigger record;
  target_function oid := to_regprocedure('public.prevent_week_submission_reopen()');
  target_table oid := 'public.weeks'::regclass;
BEGIN
  SELECT tgrelid, tgfoid, tgtype, tgenabled
  INTO existing_trigger
  FROM pg_trigger
  WHERE tgname = 'weeks_submission_guard'
    AND NOT tgisinternal;

  IF FOUND THEN
    IF existing_trigger.tgrelid <> target_table
      OR existing_trigger.tgfoid <> target_function
      OR existing_trigger.tgtype <> 27
      OR existing_trigger.tgenabled NOT IN ('O', 'A')
    THEN
      RAISE EXCEPTION 'Conflicting trigger exists: weeks_submission_guard';
    END IF;
  ELSE
    EXECUTE $create$ CREATE TRIGGER weeks_submission_guard
      BEFORE UPDATE OR DELETE ON public.weeks
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_week_submission_reopen() $create$;
  END IF;
END;
$$;

DO $$
DECLARE
  existing_trigger record;
  target_function oid := to_regprocedure('public.prevent_order_changes_after_submission()');
  target_table oid := 'public.orders'::regclass;
BEGIN
  SELECT tgrelid, tgfoid, tgtype, tgenabled
  INTO existing_trigger
  FROM pg_trigger
  WHERE tgname = 'orders_submission_guard'
    AND NOT tgisinternal;

  IF FOUND THEN
    IF existing_trigger.tgrelid <> target_table
      OR existing_trigger.tgfoid <> target_function
      OR existing_trigger.tgtype <> 31
      OR existing_trigger.tgenabled NOT IN ('O', 'A')
    THEN
      RAISE EXCEPTION 'Conflicting trigger exists: orders_submission_guard';
    END IF;
  ELSE
    EXECUTE $create$ CREATE TRIGGER orders_submission_guard
      BEFORE INSERT OR UPDATE OR DELETE ON public.orders
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_order_changes_after_submission() $create$;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_week_order_submission(p_week_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT week.orders_submitted_at
  FROM public.weeks AS week
  WHERE week.id = p_week_id;
$$;

CREATE OR REPLACE FUNCTION public.submit_week_orders(p_week_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  submitted_at timestamptz;
BEGIN
  SELECT week.orders_submitted_at
  INTO submitted_at
  FROM public.weeks AS week
  WHERE week.id = p_week_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Week not found or not accessible'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.orders AS order_row
    WHERE order_row.week_id = p_week_id
  ) THEN
    RAISE EXCEPTION 'Add at least one order before submitting'
      USING ERRCODE = '22023';
  END IF;

  IF submitted_at IS NULL OR public.is_admin() THEN
    submitted_at := pg_catalog.clock_timestamp();
    UPDATE public.weeks
    SET orders_submitted_at = submitted_at
    WHERE id = p_week_id;
  END IF;

  RETURN submitted_at;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_week_submission_reopen() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_order_changes_after_submission() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_week_order_submission(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_week_orders(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_week_order_submission(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_week_orders(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
