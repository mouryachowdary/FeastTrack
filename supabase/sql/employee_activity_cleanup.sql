-- WARNING: This permanently removes all employee login/logout history.
-- Export any activity that must be retained before running this script.
-- This operation does not delete or modify Auth users or employee profiles.

BEGIN;

LOCK TABLE public.employee_activity IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  rows_to_delete bigint;
BEGIN
  SELECT count(*) INTO rows_to_delete
  FROM public.employee_activity;
  RAISE NOTICE 'Pre-cleanup employee_activity row count: %', rows_to_delete;
END;
$$;

DELETE FROM public.employee_activity;

DO $$
DECLARE
  remaining_rows bigint;
BEGIN
  SELECT count(*) INTO remaining_rows
  FROM public.employee_activity;

  IF remaining_rows <> 0 THEN
    RAISE EXCEPTION
      'Employee activity cleanup did not complete; % row(s) remain',
      remaining_rows;
  END IF;
END;
$$;

COMMIT;
