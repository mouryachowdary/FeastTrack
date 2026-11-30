
RESET ROLE;

BEGIN;

DO $$
DECLARE
  weeks_kind "char";
  orders_kind "char";
BEGIN
  SELECT relkind INTO weeks_kind
  FROM pg_class
  WHERE oid = to_regclass('public.weeks');

  SELECT relkind INTO orders_kind
  FROM pg_class
  WHERE oid = to_regclass('public.orders');

  IF weeks_kind IS NOT NULL AND weeks_kind <> 'r' THEN
    RAISE EXCEPTION 'public.weeks exists but is not a regular table';
  END IF;

  IF orders_kind IS NOT NULL AND orders_kind <> 'r' THEN
    RAISE EXCEPTION 'public.orders exists but is not a regular table';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_date date NOT NULL UNIQUE,
  bill_total numeric NOT NULL DEFAULT 0,
  paid_by text NOT NULL DEFAULT '',
  refund_received boolean NOT NULL DEFAULT false,
  refund_received_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  vendor text NOT NULL DEFAULT '',
  prices jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT weeks_bill_range
    CHECK (bill_total >= 0 AND bill_total <= 100000)
);

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE CASCADE,
  person text NOT NULL,
  item text NOT NULL,
  amount_paid numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_amount_range
    CHECK (amount_paid >= 0 AND amount_paid <= 5000)
);

LOCK TABLE public.weeks, public.orders IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  expected_column record;
  actual_data_type text;
  actual_nullable text;
  actual_default text;
  weeks_columns smallint;
  orders_columns smallint;
  weeks_id smallint;
  weeks_order_date smallint;
  orders_id smallint;
  orders_week_id smallint;
  constraint_expression text;
  weeks_count bigint;
  orders_count bigint;
BEGIN
  SELECT count(*) INTO weeks_columns
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'weeks';

  SELECT count(*) INTO orders_columns
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'orders';

  IF weeks_columns <> 9 OR orders_columns <> 6 THEN
    RAISE EXCEPTION 'The existing weeks/orders table column count differs from the FeastTrack schema';
  END IF;

  FOR expected_column IN
    SELECT * FROM (VALUES
      ('weeks', 'id', 'uuid', 'NO', $q$gen_random_uuid()$q$),
      ('weeks', 'order_date', 'date', 'NO', NULL),
      ('weeks', 'bill_total', 'numeric', 'NO', '0'),
      ('weeks', 'paid_by', 'text', 'NO', $q$''::text$q$),
      ('weeks', 'refund_received', 'boolean', 'NO', 'false'),
      ('weeks', 'refund_received_on', 'date', 'YES', NULL),
      ('weeks', 'created_at', 'timestamp with time zone', 'NO', 'now()'),
      ('weeks', 'vendor', 'text', 'NO', $q$''::text$q$),
      ('weeks', 'prices', 'jsonb', 'NO', $q$'{}'::jsonb$q$),
      ('orders', 'id', 'uuid', 'NO', $q$gen_random_uuid()$q$),
      ('orders', 'week_id', 'uuid', 'NO', NULL),
      ('orders', 'person', 'text', 'NO', NULL),
      ('orders', 'item', 'text', 'NO', NULL),
      ('orders', 'amount_paid', 'numeric', 'NO', '0'),
      ('orders', 'created_at', 'timestamp with time zone', 'NO', 'now()')
    ) AS expected(table_name, column_name, data_type, is_nullable, column_default)
  LOOP
    SELECT data_type, is_nullable, column_default
    INTO actual_data_type, actual_nullable, actual_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = expected_column.table_name
      AND column_name = expected_column.column_name;

    IF NOT FOUND
      OR actual_data_type IS DISTINCT FROM expected_column.data_type
      OR actual_nullable IS DISTINCT FROM expected_column.is_nullable
      OR regexp_replace(lower(coalesce(actual_default, '')), '\s+', '', 'g')
        IS DISTINCT FROM regexp_replace(
          lower(coalesce(expected_column.column_default, '')),
          '\s+',
          '',
          'g'
        )
    THEN
      RAISE EXCEPTION 'Incompatible column public.%.%; expected FeastTrack type, nullability, and default',
        expected_column.table_name, expected_column.column_name;
    END IF;
  END LOOP;

  SELECT attnum INTO weeks_id
  FROM pg_attribute
  WHERE attrelid = 'public.weeks'::regclass
    AND attname = 'id' AND attnum > 0 AND NOT attisdropped;

  SELECT attnum INTO weeks_order_date
  FROM pg_attribute
  WHERE attrelid = 'public.weeks'::regclass
    AND attname = 'order_date' AND attnum > 0 AND NOT attisdropped;

  SELECT attnum INTO orders_id
  FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass
    AND attname = 'id' AND attnum > 0 AND NOT attisdropped;

  SELECT attnum INTO orders_week_id
  FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass
    AND attname = 'week_id' AND attnum > 0 AND NOT attisdropped;

  IF (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.weeks'::regclass) <> 3
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.weeks'::regclass
        AND conname = 'weeks_pkey' AND contype = 'p'
        AND conkey = ARRAY[weeks_id]::smallint[]
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.weeks'::regclass
        AND conname = 'weeks_order_date_key' AND contype = 'u'
        AND conkey = ARRAY[weeks_order_date]::smallint[]
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.weeks'::regclass
        AND conname = 'weeks_bill_range' AND contype = 'c'
        AND convalidated
    )
    OR (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.orders'::regclass) <> 3
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.orders'::regclass
        AND conname = 'orders_pkey' AND contype = 'p'
        AND conkey = ARRAY[orders_id]::smallint[]
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.orders'::regclass
        AND conname = 'orders_week_id_fkey' AND contype = 'f'
        AND conkey = ARRAY[orders_week_id]::smallint[]
        AND confrelid = 'public.weeks'::regclass
        AND confdeltype = 'c'
        AND confupdtype = 'a'
        AND convalidated
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.orders'::regclass
        AND conname = 'orders_amount_range' AND contype = 'c'
        AND convalidated
    )
  THEN
    RAISE EXCEPTION 'Incompatible weeks/orders primary keys, unique key, foreign key, or range constraints';
  END IF;

  SELECT regexp_replace(
    replace(lower(pg_get_expr(conbin, conrelid)), '::numeric', ''),
    '[[:space:]\()]',
    '',
    'g'
  )
  INTO constraint_expression
  FROM pg_constraint
  WHERE conrelid = 'public.weeks'::regclass
    AND conname = 'weeks_bill_range';

  IF constraint_expression IS DISTINCT FROM 'bill_total>=0andbill_total<=100000' THEN
    RAISE EXCEPTION 'public.weeks.weeks_bill_range has an unexpected definition';
  END IF;

  SELECT regexp_replace(
    replace(lower(pg_get_expr(conbin, conrelid)), '::numeric', ''),
    '[[:space:]\()]',
    '',
    'g'
  )
  INTO constraint_expression
  FROM pg_constraint
  WHERE conrelid = 'public.orders'::regclass
    AND conname = 'orders_amount_range';

  IF constraint_expression IS DISTINCT FROM 'amount_paid>=0andamount_paid<=5000' THEN
    RAISE EXCEPTION 'public.orders.orders_amount_range has an unexpected definition';
  END IF;

  SELECT count(*) INTO weeks_count FROM public.weeks;
  SELECT count(*) INTO orders_count FROM public.orders;

  IF weeks_count <> 0 OR orders_count <> 0 THEN
    RAISE EXCEPTION
      'Expected empty weeks/orders tables; found % week(s) and % order(s). No rows were deleted; review a separate approved cleanup.',
      weeks_count, orders_count;
  END IF;
END;
$$;

-- Corrected index creation: do not schema-qualify the index name.
CREATE INDEX IF NOT EXISTS orders_week_id_idx
  ON public.orders USING btree (week_id);

DO $$
DECLARE
  orders_table oid := 'public.orders'::regclass;
  orders_week_id smallint;
  index_oid oid := to_regclass('public.orders_week_id_idx');
  index_kind "char";
  index_method name;
  existing_index pg_index%ROWTYPE;
BEGIN
  IF index_oid IS NULL THEN
    RAISE EXCEPTION 'Expected index public.orders_week_id_idx was not created';
  END IF;

  SELECT relkind INTO index_kind
  FROM pg_class
  WHERE oid = index_oid;

  IF index_kind <> 'i' THEN
    RAISE EXCEPTION 'public.orders_week_id_idx exists but is not a regular index';
  END IF;

  SELECT attnum INTO orders_week_id
  FROM pg_attribute
  WHERE attrelid = orders_table
    AND attname = 'week_id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT * INTO existing_index
  FROM pg_index
  WHERE indexrelid = index_oid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not inspect public.orders_week_id_idx in pg_index';
  END IF;

  SELECT access_method.amname INTO index_method
  FROM pg_class AS relation
  JOIN pg_am AS access_method ON access_method.oid = relation.relam
  WHERE relation.oid = index_oid;

  IF NOT FOUND
    OR existing_index.indrelid <> orders_table
    OR existing_index.indnatts <> 1
    OR existing_index.indnkeyatts <> 1
    OR existing_index.indkey[0] <> orders_week_id
    OR existing_index.indoption[0] <> 0
    OR existing_index.indisunique
    OR existing_index.indisprimary
    OR existing_index.indisexclusion
    OR NOT existing_index.indisvalid
    OR NOT existing_index.indisready
    OR NOT existing_index.indislive
    OR existing_index.indpred IS NOT NULL
    OR existing_index.indexprs IS NOT NULL
    OR index_method <> 'btree'
    OR pg_get_indexdef(index_oid, 1, true) IS DISTINCT FROM 'week_id'
  THEN
    RAISE EXCEPTION
      'public.orders_week_id_idx must be a valid, non-unique B-tree index on exactly orders.week_id';
  END IF;
END;
$$;

ALTER TABLE public.weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.weeks, public.orders FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
