RESET ROLE;

BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  login_at timestamptz NOT NULL DEFAULT now(),
  logout_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_activity_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES auth.users (id)
    ON DELETE RESTRICT,
  CONSTRAINT employee_activity_logout_after_login_check
    CHECK (logout_at IS NULL OR logout_at >= login_at)
);

DO $$
DECLARE
  activity_table oid := 'public.employee_activity'::regclass;
  activity_id smallint;
  activity_user_id smallint;
  auth_user_id smallint;
  expected_column record;
  actual_data_type text;
  actual_nullable text;
  actual_default text;
  actual_column_count integer;
  primary_key_count integer;
  foreign_key_count integer;
  existing_foreign_key pg_constraint%ROWTYPE;
  check_constraint_count integer;
  existing_check pg_constraint%ROWTYPE;
  check_expression text;
  constraint_count integer;
BEGIN
  IF (SELECT relkind FROM pg_class WHERE oid = activity_table) <> 'r' THEN
    RAISE EXCEPTION 'public.employee_activity must be a regular table';
  END IF;

  SELECT count(*)
  INTO actual_column_count
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'employee_activity';

  IF actual_column_count <> 5 THEN
    RAISE EXCEPTION
      'public.employee_activity must have exactly the five expected columns; found %',
      actual_column_count;
  END IF;

  FOR expected_column IN
    SELECT * FROM (VALUES
      ('id', 'uuid', 'NO', 'gen_random_uuid()'),
      ('user_id', 'uuid', 'NO', NULL::text),
      ('login_at', 'timestamp with time zone', 'NO', 'now()'),
      ('logout_at', 'timestamp with time zone', 'YES', NULL::text),
      ('created_at', 'timestamp with time zone', 'NO', 'now()')
    ) AS expected(column_name, data_type, is_nullable, column_default)
  LOOP
    SELECT data_type, is_nullable, column_default
    INTO actual_data_type, actual_nullable, actual_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employee_activity'
      AND column_name = expected_column.column_name;

    IF NOT FOUND
      OR actual_data_type IS DISTINCT FROM expected_column.data_type
      OR actual_nullable IS DISTINCT FROM expected_column.is_nullable
      OR regexp_replace(lower(coalesce(actual_default, '')), '[[:space:]]', '', 'g')
        IS DISTINCT FROM regexp_replace(
          lower(coalesce(expected_column.column_default, '')),
          '[[:space:]]',
          '',
          'g'
        )
    THEN
      RAISE EXCEPTION
        'Incompatible public.employee_activity.%; expected type %, nullable %, default %',
        expected_column.column_name,
        expected_column.data_type,
        expected_column.is_nullable,
        expected_column.column_default;
    END IF;
  END LOOP;

  SELECT attnum INTO activity_id
  FROM pg_attribute
  WHERE attrelid = activity_table
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT attnum
  INTO activity_user_id
  FROM pg_attribute
  WHERE attrelid = activity_table
    AND attname = 'user_id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT attnum INTO auth_user_id
  FROM pg_attribute
  WHERE attrelid = 'auth.users'::regclass
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT count(*)
  INTO primary_key_count
  FROM pg_constraint
  WHERE conrelid = activity_table
    AND contype = 'p';

  IF primary_key_count <> 1
    OR NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conrelid = activity_table
        AND conname = 'employee_activity_pkey'
        AND contype = 'p'
        AND conkey = ARRAY[activity_id]::smallint[]
        AND convalidated
        AND NOT condeferrable
    )
  THEN
    RAISE EXCEPTION
      'public.employee_activity must have a validated primary key on id';
  END IF;

  SELECT count(*)
  INTO foreign_key_count
  FROM pg_constraint
  WHERE conrelid = activity_table
    AND contype = 'f';

  IF foreign_key_count > 1 THEN
    RAISE EXCEPTION
      'Unexpected foreign keys exist on public.employee_activity; review them manually';
  ELSIF foreign_key_count = 0 THEN
    ALTER TABLE public.employee_activity
      ADD CONSTRAINT employee_activity_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES auth.users (id)
      ON DELETE RESTRICT;
  ELSE
    SELECT *
    INTO existing_foreign_key
    FROM pg_constraint
    WHERE conrelid = activity_table
      AND contype = 'f';

    IF existing_foreign_key.conname <> 'employee_activity_user_id_fkey'
      OR existing_foreign_key.conkey <> ARRAY[activity_user_id]::smallint[]
      OR existing_foreign_key.confrelid <> 'auth.users'::regclass
      OR existing_foreign_key.confkey <> ARRAY[auth_user_id]::smallint[]
      OR existing_foreign_key.confdeltype <> 'r'
      OR existing_foreign_key.confupdtype <> 'a'
      OR NOT existing_foreign_key.convalidated
      OR existing_foreign_key.condeferrable
      OR existing_foreign_key.condeferred
    THEN
      RAISE EXCEPTION
        'The existing foreign key on public.employee_activity conflicts with the expected validated user_id -> auth.users(id) ON DELETE RESTRICT constraint';
    END IF;
  END IF;

  SELECT count(*)
  INTO check_constraint_count
  FROM pg_constraint
  WHERE conrelid = activity_table
    AND conname = 'employee_activity_logout_after_login_check';

  IF check_constraint_count = 0 THEN
    ALTER TABLE public.employee_activity
      ADD CONSTRAINT employee_activity_logout_after_login_check
      CHECK (logout_at IS NULL OR logout_at >= login_at);
  ELSE
    SELECT *
    INTO existing_check
    FROM pg_constraint
    WHERE conrelid = activity_table
      AND conname = 'employee_activity_logout_after_login_check';

    IF existing_check.contype <> 'c' OR NOT existing_check.convalidated THEN
      RAISE EXCEPTION
        'The existing employee_activity_logout_after_login_check is not a validated CHECK constraint';
    END IF;

    check_expression := regexp_replace(
      lower(pg_get_expr(existing_check.conbin, activity_table)),
      '[[:space:]\()]',
      '',
      'g'
    );

    IF check_expression IS DISTINCT FROM 'logout_atisnullorlogout_at>=login_at' THEN
      RAISE EXCEPTION
        'The existing employee_activity_logout_after_login_check has an unexpected definition';
    END IF;
  END IF;

  SELECT count(*)
  INTO constraint_count
  FROM pg_constraint
  WHERE conrelid = activity_table;

  IF constraint_count <> 3
    OR EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conrelid = activity_table
        AND conname NOT IN (
          'employee_activity_pkey',
          'employee_activity_user_id_fkey',
          'employee_activity_logout_after_login_check'
        )
    )
  THEN
    RAISE EXCEPTION
      'public.employee_activity has unexpected constraints; expected only its primary key, user foreign key, and logout timestamp check';
  END IF;

END
$$;

DO $$
DECLARE
  activity_table oid := 'public.employee_activity'::regclass;
  expected_index record;
  index_oid oid;
  index_kind "char";
  index_method name;
  existing_index pg_index%ROWTYPE;
  activity_user_id smallint;
  activity_login_at smallint;
BEGIN
  SELECT attnum INTO activity_user_id
  FROM pg_attribute
  WHERE attrelid = activity_table
    AND attname = 'user_id'
    AND attnum > 0
    AND NOT attisdropped;

  SELECT attnum INTO activity_login_at
  FROM pg_attribute
  WHERE attrelid = activity_table
    AND attname = 'login_at'
    AND attnum > 0
    AND NOT attisdropped;

  FOR expected_index IN
    SELECT * FROM (VALUES
      ('employee_activity_user_id_idx', 'user_id', activity_user_id, false),
      ('employee_activity_login_at_idx', 'login_at DESC', activity_login_at, true)
    ) AS expected(index_name, key_definition, column_number, is_descending)
  LOOP
    SELECT relation.oid, relation.relkind
    INTO index_oid, index_kind
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname = expected_index.index_name;

    IF NOT FOUND THEN
      EXECUTE format(
        'CREATE INDEX %I ON public.employee_activity USING btree (%s)',
        expected_index.index_name,
        expected_index.key_definition
      );
    ELSE
      IF index_kind <> 'i' THEN
        RAISE EXCEPTION
          'public.% exists but is not a regular index',
          expected_index.index_name;
      END IF;

      SELECT *
      INTO existing_index
      FROM pg_index
      WHERE indexrelid = index_oid;

      IF NOT FOUND THEN
        RAISE EXCEPTION
          'Could not inspect index public.% in pg_index',
          expected_index.index_name;
      END IF;

      SELECT access_method.amname
      INTO index_method
      FROM pg_class AS relation
      JOIN pg_am AS access_method ON access_method.oid = relation.relam
      WHERE relation.oid = index_oid;

      IF NOT FOUND
        OR existing_index.indrelid <> activity_table
        OR existing_index.indnatts <> 1
        OR existing_index.indnkeyatts <> 1
        OR existing_index.indkey[0] <> expected_index.column_number
        OR (((existing_index.indoption[0]::integer & 1) = 1))
          <> expected_index.is_descending
        OR existing_index.indisunique
        OR existing_index.indisprimary
        OR existing_index.indisexclusion
        OR NOT existing_index.indisvalid
        OR NOT existing_index.indisready
        OR NOT existing_index.indislive
        OR existing_index.indpred IS NOT NULL
        OR existing_index.indexprs IS NOT NULL
        OR index_method <> 'btree'
        OR pg_get_indexdef(index_oid, 1, true)
          IS DISTINCT FROM expected_index.key_definition
      THEN
        RAISE EXCEPTION
          'Existing index public.% has an incompatible definition',
          expected_index.index_name;
      END IF;
    END IF;
  END LOOP;

END
$$;

ALTER TABLE public.employee_activity ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.employee_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.employee_activity TO authenticated;
GRANT ALL ON TABLE public.employee_activity TO service_role;

DO $$
DECLARE
  activity_table oid := 'public.employee_activity'::regclass;
  existing_policy pg_policy%ROWTYPE;
  policy_expression text;
  policy_count integer;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policy
    WHERE polrelid = activity_table
      AND polname <> 'Admins can view employee activity'
  ) THEN
    RAISE EXCEPTION
      'Unexpected permissive or restrictive policy exists on public.employee_activity; review it before granting admin-only activity access';
  END IF;

  SELECT *
  INTO existing_policy
  FROM pg_policy
  WHERE polrelid = activity_table
    AND polname = 'Admins can view employee activity';

  IF FOUND THEN
    policy_expression := regexp_replace(
      pg_get_expr(existing_policy.polqual, existing_policy.polrelid),
      '[[:space:]]+',
      '',
      'g'
    );

    IF existing_policy.polcmd <> 'r'
      OR existing_policy.polroles <> ARRAY['authenticated'::regrole::oid]
      OR NOT existing_policy.polpermissive
      OR existing_policy.polwithcheck IS NOT NULL
      OR policy_expression IS NULL
      OR policy_expression NOT IN ('public.is_admin()', 'is_admin()')
    THEN
      RAISE EXCEPTION
        'The existing "Admins can view employee activity" policy conflicts with the expected authenticated/public.is_admin() policy';
    END IF;
  ELSE
    EXECUTE 'CREATE POLICY "Admins can view employee activity"
      ON public.employee_activity
      FOR SELECT
      TO authenticated
      USING (public.is_admin())';
  END IF;

  SELECT count(*)
  INTO policy_count
  FROM pg_policy
  WHERE polrelid = activity_table;

  IF policy_count <> 1 THEN
    RAISE EXCEPTION
      'public.employee_activity must have exactly the admin-only SELECT policy';
  END IF;
END
$$;

DO $$
DECLARE
  function_count integer;
  trusted_owner_oid oid := 'postgres'::regrole;
  existing_function pg_proc%ROWTYPE;
  function_language name;
  expected_function_body text :=
    'BEGIN UPDATE public.employee_activity SET logout_at = pg_catalog.now() WHERE id = p_activity_id AND user_id = p_user_id AND logout_at IS NULL; RETURN FOUND; END;';
BEGIN
  SELECT count(*)
  INTO function_count
  FROM pg_proc AS p
  JOIN pg_namespace AS ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.proname = 'record_employee_logout';

  IF function_count > 1 THEN
    RAISE EXCEPTION
      'Multiple public.record_employee_logout overloads exist; review them manually';
  ELSIF function_count = 0 THEN
    IF current_user::regrole::oid <> trusted_owner_oid THEN
      RAISE EXCEPTION
        'Cannot create public.record_employee_logout unless the SQL Editor execution role is the trusted owner postgres';
    END IF;

    EXECUTE $create_function$
      CREATE FUNCTION public.record_employee_logout(
        p_activity_id uuid,
        p_user_id uuid
      )
      RETURNS boolean
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = ''
      AS $function_body$
      BEGIN
        UPDATE public.employee_activity
        SET logout_at = pg_catalog.now()
        WHERE id = p_activity_id
          AND user_id = p_user_id
          AND logout_at IS NULL;

        RETURN FOUND;
      END;
      $function_body$
    $create_function$;
  ELSE
    SELECT p.*
    INTO existing_function
    FROM pg_proc AS p
    JOIN pg_namespace AS ns ON ns.oid = p.pronamespace
    WHERE ns.nspname = 'public'
      AND p.proname = 'record_employee_logout';

    SELECT l.lanname
    INTO function_language
    FROM pg_language AS l
    WHERE l.oid = existing_function.prolang;

    IF existing_function.prokind <> 'f'
      OR existing_function.pronargs <> 2
      OR oidvectortypes(existing_function.proargtypes) <> 'uuid, uuid'
      OR existing_function.proargnames
        IS DISTINCT FROM ARRAY['p_activity_id', 'p_user_id']::text[]
      OR existing_function.proargmodes IS NOT NULL
      OR existing_function.pronargdefaults <> 0
      OR existing_function.provariadic <> 0
      OR existing_function.prorettype <> 'boolean'::regtype
      OR existing_function.proretset
      OR function_language <> 'plpgsql'
      OR existing_function.prosecdef
      OR existing_function.proconfig
        IS DISTINCT FROM ARRAY['search_path=""']::text[]
      OR existing_function.proowner <> trusted_owner_oid
      OR regexp_replace(
        lower(existing_function.prosrc),
        '[[:space:]]',
        '',
        'g'
      ) IS DISTINCT FROM regexp_replace(
        lower(expected_function_body),
        '[[:space:]]',
        '',
        'g'
      )
    THEN
      RAISE EXCEPTION
        'Existing public.record_employee_logout has an incompatible signature, implementation, security configuration, or owner; review it manually';
    END IF;
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.record_employee_logout(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  function_oid oid := 'public.record_employee_logout(uuid, uuid)'::regprocedure;
  service_role_oid oid := 'service_role'::regrole;
  existing_grant record;
BEGIN
  FOR existing_grant IN
    SELECT DISTINCT acl.grantee, pg_get_userbyid(acl.grantee) AS role_name
    FROM pg_proc AS p
    CROSS JOIN LATERAL aclexplode(
      COALESCE(p.proacl, acldefault('f', p.proowner))
    ) AS acl
    WHERE p.oid = function_oid
      AND acl.privilege_type = 'EXECUTE'
      AND acl.grantee <> p.proowner
      AND acl.grantee <> service_role_oid
      AND acl.grantee <> 0
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION public.record_employee_logout(uuid, uuid) FROM %I',
      existing_grant.role_name
    );
  END LOOP;
END
$$;

REVOKE ALL ON FUNCTION public.record_employee_logout(uuid, uuid)
  FROM service_role;

GRANT EXECUTE ON FUNCTION public.record_employee_logout(uuid, uuid)
  TO service_role;

DO $$
DECLARE
  function_oid oid := 'public.record_employee_logout(uuid, uuid)'::regprocedure;
  service_role_oid oid := 'service_role'::regrole;
  trusted_owner_oid oid := 'postgres'::regrole;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_roles AS r
    WHERE r.rolsuper
      AND r.rolname NOT IN ('postgres', 'service_role')
  ) THEN
    RAISE EXCEPTION
      'Unexpected superuser roles can bypass function EXECUTE restrictions; review them manually';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    CROSS JOIN LATERAL aclexplode(
      COALESCE(p.proacl, acldefault('f', p.proowner))
    ) AS acl
    WHERE p.oid = function_oid
      AND acl.privilege_type = 'EXECUTE'
      AND acl.grantee <> p.proowner
      AND acl.grantee <> service_role_oid
  ) THEN
    RAISE EXCEPTION
      'Could not restrict record_employee_logout execution to service_role and its owner';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles AS r
    WHERE r.rolname NOT IN ('service_role', 'postgres')
      AND NOT r.rolsuper
      AND (
        has_function_privilege(r.oid, function_oid, 'EXECUTE')
        OR pg_has_role(r.oid, service_role_oid, 'USAGE')
        OR pg_has_role(r.oid, trusted_owner_oid, 'USAGE')
      )
  ) THEN
    RAISE EXCEPTION
      'A role other than service_role or the trusted owner inherits or otherwise has EXECUTE access to record_employee_logout';
  END IF;
END
$$;

COMMIT;
