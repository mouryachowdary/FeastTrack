RESET ROLE;

BEGIN;

LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;

-- Reconciles team access with the migration schema while keeping invitations server-only.
-- Unrelated orders_amount_range and weeks_bill_range checks are intentionally excluded.
CREATE TABLE IF NOT EXISTS public.team_members (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.team_invites (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  table_oid oid;
BEGIN
  FOREACH table_oid IN ARRAY ARRAY[
    'public.team_members'::regclass::oid,
    'public.team_invites'::regclass::oid
  ]
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_attribute AS a
      WHERE a.attrelid = table_oid
        AND a.attnum > 0
        AND NOT a.attisdropped
        AND (
          (table_oid = 'public.team_members'::regclass::oid
            AND a.attname NOT IN ('user_id', 'email', 'created_at'))
          OR
          (table_oid = 'public.team_invites'::regclass::oid
            AND a.attname NOT IN ('email', 'created_at'))
        )
    ) THEN
      RAISE EXCEPTION 'Unexpected column found on team access table %',
        table_oid::regclass;
    END IF;
  END LOOP;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'team_members'
  ) <> 3
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_members'
      AND column_name = 'user_id' AND udt_name = 'uuid'
      AND is_nullable = 'NO' AND column_default IS NULL
  )
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_members'
      AND column_name = 'email' AND data_type = 'text'
      AND is_nullable = 'NO' AND column_default IS NULL
  )
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_members'
      AND column_name = 'created_at'
      AND data_type = 'timestamp with time zone'
      AND is_nullable = 'NO'
      AND regexp_replace(lower(column_default), '\s+', '', 'g') IN ('now()', 'pg_catalog.now()')
  )
  OR (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'team_invites'
  ) <> 2
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_invites'
      AND column_name = 'email' AND data_type = 'text'
      AND is_nullable = 'NO' AND column_default IS NULL
  )
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_invites'
      AND column_name = 'created_at'
      AND data_type = 'timestamp with time zone'
      AND is_nullable = 'NO'
      AND regexp_replace(lower(column_default), '\s+', '', 'g') IN ('now()', 'pg_catalog.now()')
  ) THEN
    RAISE EXCEPTION 'Existing team access table columns differ from drizzle/migrations/0002_team_only_access.sql';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE conrelid = 'public.team_members'::regclass) <> 2
  OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_members'::regclass
      AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (user_id)'
  )
  OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_members'::regclass
      AND contype = 'f'
      AND convalidated
      AND pg_get_constraintdef(oid) =
        'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'
  )
  OR (SELECT count(*) FROM pg_constraint
      WHERE conrelid = 'public.team_invites'::regclass) <> 1
  OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_invites'::regclass
      AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (email)'
  ) THEN
    RAISE EXCEPTION 'Existing team access table constraints differ from drizzle/migrations/0002_team_only_access.sql';
  END IF;
END;
$$;

DO $$
DECLARE
  profile_table oid := to_regclass('public."User Authentication"');
  profile_id smallint;
  auth_id smallint;
  orphan_count bigint;
  missing_email_count bigint;
  member_missing_email_count bigint;
BEGIN
  IF profile_table IS NULL THEN
    RAISE EXCEPTION 'Expected public."User Authentication" profile table was not found';
  END IF;

  SELECT attnum INTO profile_id
  FROM pg_attribute
  WHERE attrelid = profile_table
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped
    AND atttypid = 'uuid'::regtype
    AND attnotnull;

  SELECT attnum INTO auth_id
  FROM pg_attribute
  WHERE attrelid = 'auth.users'::regclass
    AND attname = 'id'
    AND attnum > 0
    AND NOT attisdropped
    AND atttypid = 'uuid'::regtype
    AND attnotnull;

  IF profile_id IS NULL OR auth_id IS NULL THEN
    RAISE EXCEPTION 'Expected UUID primary-key columns were not found on the profile and Auth tables';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = profile_table
      AND contype = 'p'
      AND conkey = ARRAY[profile_id]::smallint[]
  ) THEN
    RAISE EXCEPTION 'public."User Authentication".id is not the profile table primary key';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = profile_table
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
      AND conkey = ARRAY[profile_id]::smallint[]
      AND confkey = ARRAY[auth_id]::smallint[]
      AND confdeltype = 'c'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Expected validated profile id foreign key to auth.users(id) with ON DELETE CASCADE was not found';
  END IF;

  SELECT count(*) INTO orphan_count
  FROM public."User Authentication" AS profile
  LEFT JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE auth_user.id IS NULL;

  IF orphan_count > 0 THEN
    RAISE EXCEPTION 'Cannot backfill team access: found % profile(s) without a matching auth.users row',
      orphan_count;
  END IF;

  SELECT count(*) INTO missing_email_count
  FROM public."User Authentication" AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE auth_user.email IS NULL;

  IF missing_email_count > 0 THEN
    RAISE EXCEPTION 'Cannot preserve email addresses for % profile(s) because auth.users.email is NULL',
      missing_email_count;
  END IF;

  SELECT count(*) INTO member_missing_email_count
  FROM public.team_members AS member
  JOIN auth.users AS auth_user ON auth_user.id = member.user_id
  WHERE auth_user.email IS NULL;

  IF member_missing_email_count > 0 THEN
    RAISE EXCEPTION 'Cannot synchronize % existing team member(s) because auth.users.email is NULL',
      member_missing_email_count;
  END IF;

  UPDATE public.team_members AS member
  SET email = auth_user.email
  FROM auth.users AS auth_user
  WHERE auth_user.id = member.user_id
    AND member.email IS DISTINCT FROM auth_user.email;

  INSERT INTO public.team_members (user_id, email)
  SELECT profile.id, auth_user.email
  FROM public."User Authentication" AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  ON CONFLICT (user_id) DO UPDATE
    SET email = EXCLUDED.email;

  IF EXISTS (
    SELECT 1
    FROM public."User Authentication" AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.team_members AS member ON member.user_id = profile.id
    WHERE member.user_id IS NULL
      OR member.email IS DISTINCT FROM auth_user.email
  ) THEN
    RAISE EXCEPTION 'Team membership backfill did not synchronize every valid profile';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.team_members AS member
    JOIN auth.users AS auth_user ON auth_user.id = member.user_id
    WHERE member.email IS DISTINCT FROM auth_user.email
  ) THEN
    RAISE EXCEPTION 'Existing team member email synchronization did not complete';
  END IF;
END;
$$;

DO $$
DECLARE
  trusted_owner_oid oid := 'postgres'::regrole;
  existing_function pg_proc%ROWTYPE;
BEGIN
  SELECT p.* INTO existing_function
  FROM pg_proc AS p
  WHERE p.oid = to_regprocedure('public.is_team_member(uuid)')::oid;

  IF NOT FOUND THEN
    IF current_user::regrole::oid <> trusted_owner_oid THEN
      RAISE EXCEPTION
        'Cannot create public.is_team_member(uuid) unless the SQL Editor execution role is the trusted owner postgres';
    END IF;

    EXECUTE $create$
      CREATE FUNCTION public.is_team_member(_uid uuid)
      RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = ''
      AS $body$
        SELECT EXISTS (
          SELECT 1 FROM public.team_members WHERE user_id = _uid
        )
      $body$
    $create$;
  ELSIF existing_function.prorettype <> 'boolean'::regtype
    OR existing_function.proowner <> trusted_owner_oid
    OR existing_function.provolatile <> 's'
    OR NOT existing_function.prosecdef
    OR existing_function.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'sql')
    OR existing_function.proargnames IS DISTINCT FROM ARRAY['_uid']::text[]
    OR NOT (
      existing_function.proconfig = ARRAY['search_path=public']::text[]
      OR existing_function.proconfig = ARRAY['search_path=""']::text[]
    )
    OR regexp_replace(lower(existing_function.prosrc), '\s+', '', 'g') <>
      'selectexists(select1frompublic.team_memberswhereuser_id=_uid)'
  THEN
    RAISE EXCEPTION 'Conflicting definition exists for public.is_team_member(uuid)';
  END IF;
END;
$$;

ALTER FUNCTION public.is_team_member(uuid) SET search_path = '';

DO $$
DECLARE
  trusted_owner_oid oid := 'postgres'::regrole;
  existing_function pg_proc%ROWTYPE;
BEGIN
  SELECT p.* INTO existing_function
  FROM pg_proc AS p
  WHERE p.oid = to_regprocedure('public.join_team_if_allowed()')::oid;

  IF NOT FOUND THEN
    IF current_user::regrole::oid <> trusted_owner_oid THEN
      RAISE EXCEPTION
        'Cannot create public.join_team_if_allowed() unless the SQL Editor execution role is the trusted owner postgres';
    END IF;

    EXECUTE $create$
      CREATE FUNCTION public.join_team_if_allowed()
      RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        PERFORM pg_catalog.pg_advisory_xact_lock(
          pg_catalog.hashtextextended('public.team_members:first-member-bootstrap', 0)
        );

        IF NOT EXISTS (SELECT 1 FROM public.team_members)
           OR EXISTS (
             SELECT 1 FROM public.team_invites
             WHERE pg_catalog.lower(email) = pg_catalog.lower(NEW.email)
           ) THEN
          INSERT INTO public.team_members (user_id, email)
          VALUES (NEW.id, coalesce(NEW.email, ''))
          ON CONFLICT DO NOTHING;
        END IF;
        RETURN NEW;
      END;
      $body$
    $create$;
  ELSIF existing_function.prorettype <> 'trigger'::regtype
    OR existing_function.proowner <> trusted_owner_oid
    OR existing_function.provolatile <> 'v'
    OR NOT existing_function.prosecdef
    OR existing_function.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
    OR existing_function.pronargs <> 0
    OR NOT (
      (
        existing_function.proconfig = ARRAY['search_path=public']::text[]
        AND regexp_replace(lower(existing_function.prosrc), '\s+', '', 'g') IN (
          'beginifnotexists(select1frompublic.team_members)orexists(select1frompublic.team_inviteswherelower(email)=lower(new.email))theninsertintopublic.team_members(user_id,email)values(new.id,coalesce(new.email,''''))onconflictdonothing;endif;returnnew;end;',
          'beginifnotexists(select1frompublic.team_members)orexists(select1frompublic.team_inviteswherelower(email)=lower(new.email))theninsertintopublic.team_members(user_id,email)values(new.id,coalesce(new.email,''''))onconflictdonothing;endif;returnnew;end'
        )
      )
      OR
      (
        existing_function.proconfig = ARRAY['search_path=""']::text[]
        AND regexp_replace(lower(existing_function.prosrc), '\s+', '', 'g') IN (
          'beginifnotexists(select1frompublic.team_members)orexists(select1frompublic.team_inviteswherepg_catalog.lower(email)=pg_catalog.lower(new.email))theninsertintopublic.team_members(user_id,email)values(new.id,coalesce(new.email,''''))onconflictdonothing;endif;returnnew;end;',
          'beginperformpg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''public.team_members:first-member-bootstrap'',0));ifnotexists(select1frompublic.team_members)orexists(select1frompublic.team_inviteswherepg_catalog.lower(email)=pg_catalog.lower(new.email))theninsertintopublic.team_members(user_id,email)values(new.id,coalesce(new.email,''''))onconflictdonothing;endif;returnnew;end;'
        )
      )
    )
  THEN
    RAISE EXCEPTION 'Conflicting definition exists for public.join_team_if_allowed()';
  ELSE
    EXECUTE $replace$
      CREATE OR REPLACE FUNCTION public.join_team_if_allowed()
      RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        PERFORM pg_catalog.pg_advisory_xact_lock(
          pg_catalog.hashtextextended('public.team_members:first-member-bootstrap', 0)
        );

        IF NOT EXISTS (SELECT 1 FROM public.team_members)
           OR EXISTS (
             SELECT 1 FROM public.team_invites
             WHERE pg_catalog.lower(email) = pg_catalog.lower(NEW.email)
           ) THEN
          INSERT INTO public.team_members (user_id, email)
          VALUES (NEW.id, coalesce(NEW.email, ''))
          ON CONFLICT DO NOTHING;
        END IF;
        RETURN NEW;
      END;
      $body$
    $replace$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.is_team_member(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_team_member(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.join_team_if_allowed()
  FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  trusted_owner_oid oid := 'postgres'::regrole;
  existing_trigger pg_trigger%ROWTYPE;
  trigger_function pg_proc%ROWTYPE;
  trigger_count integer;
BEGIN
  SELECT count(*) INTO trigger_count
  FROM pg_trigger
  WHERE tgname = 'on_auth_user_join_team'
    AND NOT tgisinternal;

  IF trigger_count > 1 THEN
    RAISE EXCEPTION 'Multiple non-internal triggers named on_auth_user_join_team exist';
  ELSIF trigger_count = 1 THEN
    SELECT t.* INTO existing_trigger
    FROM pg_trigger AS t
    WHERE t.tgname = 'on_auth_user_join_team'
      AND NOT t.tgisinternal;

    IF existing_trigger.tgrelid <> 'auth.users'::regclass::oid
      OR existing_trigger.tgfoid <> 'public.join_team_if_allowed()'::regprocedure::oid
      OR existing_trigger.tgtype <> 5
      OR existing_trigger.tgenabled <> 'O'
      OR existing_trigger.tgqual IS NOT NULL
      OR COALESCE(array_length(existing_trigger.tgattr, 1), 0) <> 0
      OR existing_trigger.tgnargs <> 0
      OR existing_trigger.tgisinternal
    THEN
      RAISE EXCEPTION
        'Conflicting definition exists for trigger on_auth_user_join_team; expected enabled AFTER INSERT FOR EACH ROW on auth.users';
    END IF;
  ELSE
    EXECUTE 'CREATE TRIGGER on_auth_user_join_team
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.join_team_if_allowed()';

    SELECT t.* INTO existing_trigger
    FROM pg_trigger AS t
    WHERE t.tgname = 'on_auth_user_join_team'
      AND NOT t.tgisinternal;

    IF NOT FOUND
      OR existing_trigger.tgrelid <> 'auth.users'::regclass::oid
      OR existing_trigger.tgfoid <> 'public.join_team_if_allowed()'::regprocedure::oid
      OR existing_trigger.tgtype <> 5
      OR existing_trigger.tgenabled <> 'O'
      OR existing_trigger.tgqual IS NOT NULL
      OR COALESCE(array_length(existing_trigger.tgattr, 1), 0) <> 0
      OR existing_trigger.tgnargs <> 0
      OR existing_trigger.tgisinternal
    THEN
      RAISE EXCEPTION
        'Created trigger on_auth_user_join_team does not match the expected enabled AFTER INSERT FOR EACH ROW definition';
    END IF;
  END IF;

  SELECT p.* INTO trigger_function
  FROM pg_proc AS p
  WHERE p.oid = 'public.join_team_if_allowed()'::regprocedure::oid;

  IF NOT FOUND OR trigger_function.proowner <> trusted_owner_oid THEN
    RAISE EXCEPTION
      'public.join_team_if_allowed() must be owned by trusted role postgres';
  END IF;
END;
$$;

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.team_members, public.team_invites
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.team_members TO authenticated;
GRANT ALL ON TABLE public.team_members, public.team_invites TO service_role;

DO $$
DECLARE
  existing_policy pg_policy%ROWTYPE;
  policy_expression text;
BEGIN
  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.team_members'::regclass
    AND polname = 'members see team';

  IF FOUND THEN
    policy_expression := lower(regexp_replace(
      pg_get_expr(existing_policy.polqual, existing_policy.polrelid),
      '\s+', '', 'g'
    ));
    IF existing_policy.polcmd <> 'r'
      OR existing_policy.polroles <> ARRAY['authenticated'::regrole::oid]
      OR NOT existing_policy.polpermissive
      OR existing_policy.polwithcheck IS NOT NULL
      OR COALESCE(policy_expression, '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
    THEN
      RAISE EXCEPTION 'Conflicting policy exists: public.team_members."members see team"';
    END IF;
  ELSE
    EXECUTE 'CREATE POLICY "members see team" ON public.team_members
      FOR SELECT TO authenticated
      USING (public.is_team_member(auth.uid()))';
  END IF;

  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.team_invites'::regclass
    AND polname = 'members manage invites';

  IF FOUND THEN
    policy_expression := lower(regexp_replace(
      pg_get_expr(existing_policy.polqual, existing_policy.polrelid),
      '\s+', '', 'g'
    ));
    IF existing_policy.polcmd <> '*'
      OR existing_policy.polroles <> ARRAY['authenticated'::regrole::oid]
      OR NOT existing_policy.polpermissive
      OR existing_policy.polwithcheck IS NULL
      OR COALESCE(policy_expression, '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
      OR COALESCE(lower(regexp_replace(
        pg_get_expr(existing_policy.polwithcheck, existing_policy.polrelid),
        '\s+', '', 'g'
      )), '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
    THEN
      RAISE EXCEPTION 'Conflicting policy exists: public.team_invites."members manage invites"';
    END IF;

    EXECUTE 'DROP POLICY "members manage invites" ON public.team_invites';
  END IF;
END;
$$;

DO $$
DECLARE
  existing_policy pg_policy%ROWTYPE;
BEGIN
  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.weeks'::regclass
    AND polname = 'team access weeks';
  IF FOUND THEN
    IF existing_policy.polcmd <> '*'
      OR NOT (
        existing_policy.polroles @> ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]
        AND existing_policy.polroles <@ ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]
      )
      OR cardinality(existing_policy.polroles) <> 2
      OR NOT existing_policy.polpermissive
      OR lower(pg_get_expr(existing_policy.polqual, existing_policy.polrelid)) IS DISTINCT FROM 'true'
      OR lower(pg_get_expr(existing_policy.polwithcheck, existing_policy.polrelid)) IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION 'Conflicting legacy policy exists: public.weeks."team access weeks"';
    END IF;
    EXECUTE 'DROP POLICY "team access weeks" ON public.weeks';
  END IF;

  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.orders'::regclass
    AND polname = 'team access orders';
  IF FOUND THEN
    IF existing_policy.polcmd <> '*'
      OR NOT (
        existing_policy.polroles @> ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]
        AND existing_policy.polroles <@ ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]
      )
      OR cardinality(existing_policy.polroles) <> 2
      OR NOT existing_policy.polpermissive
      OR lower(pg_get_expr(existing_policy.polqual, existing_policy.polrelid)) IS DISTINCT FROM 'true'
      OR lower(pg_get_expr(existing_policy.polwithcheck, existing_policy.polrelid)) IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION 'Conflicting legacy policy exists: public.orders."team access orders"';
    END IF;
    EXECUTE 'DROP POLICY "team access orders" ON public.orders';
  END IF;
END;
$$;

ALTER TABLE public.weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.weeks, public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.weeks, public.orders TO authenticated;
GRANT ALL ON TABLE public.weeks, public.orders TO service_role;

DO $$
DECLARE
  existing_policy pg_policy%ROWTYPE;
  policy_expression text;
BEGIN
  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.weeks'::regclass
    AND polname = 'team members weeks';
  IF FOUND THEN
    policy_expression := lower(regexp_replace(
      pg_get_expr(existing_policy.polqual, existing_policy.polrelid),
      '\s+', '', 'g'
    ));
    IF existing_policy.polcmd <> '*'
      OR existing_policy.polroles <> ARRAY['authenticated'::regrole::oid]
      OR NOT existing_policy.polpermissive
      OR COALESCE(policy_expression, '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
      OR COALESCE(lower(regexp_replace(
        pg_get_expr(existing_policy.polwithcheck, existing_policy.polrelid),
        '\s+', '', 'g'
      )), '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
    THEN
      RAISE EXCEPTION 'Conflicting policy exists: public.weeks."team members weeks"';
    END IF;
  ELSE
    EXECUTE 'CREATE POLICY "team members weeks" ON public.weeks
      FOR ALL TO authenticated
      USING (public.is_team_member(auth.uid()))
      WITH CHECK (public.is_team_member(auth.uid()))';
  END IF;

  SELECT * INTO existing_policy
  FROM pg_policy
  WHERE polrelid = 'public.orders'::regclass
    AND polname = 'team members orders';
  IF FOUND THEN
    policy_expression := lower(regexp_replace(
      pg_get_expr(existing_policy.polqual, existing_policy.polrelid),
      '\s+', '', 'g'
    ));
    IF existing_policy.polcmd <> '*'
      OR existing_policy.polroles <> ARRAY['authenticated'::regrole::oid]
      OR NOT existing_policy.polpermissive
      OR COALESCE(policy_expression, '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
      OR COALESCE(lower(regexp_replace(
        pg_get_expr(existing_policy.polwithcheck, existing_policy.polrelid),
        '\s+', '', 'g'
      )), '') NOT IN (
        'public.is_team_member(auth.uid())',
        'is_team_member(auth.uid())'
      )
    THEN
      RAISE EXCEPTION 'Conflicting policy exists: public.orders."team members orders"';
    END IF;
  ELSE
    EXECUTE 'CREATE POLICY "team members orders" ON public.orders
      FOR ALL TO authenticated
      USING (public.is_team_member(auth.uid()))
      WITH CHECK (public.is_team_member(auth.uid()))';
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.team_members'::regclass
      AND polname <> 'members see team'
  )
  OR EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.team_invites'::regclass
  )
  OR EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.weeks'::regclass
      AND polname <> 'team members weeks'
  )
  OR EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.orders'::regclass
      AND polname <> 'team members orders'
  ) THEN
    RAISE EXCEPTION 'Unexpected additional team-access policy exists; review it before applying this setup';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND rolbypassrls
  ) THEN
    RAISE EXCEPTION 'service_role is missing or does not bypass RLS; review the Supabase role configuration';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.team_invites', 'INSERT')
    OR NOT has_table_privilege('service_role', 'public.team_invites', 'UPDATE')
    OR NOT has_table_privilege('service_role', 'public.team_members', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.team_members', 'INSERT')
  THEN
    RAISE EXCEPTION 'service_role lacks required team invitation or membership privileges';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.team_members', 'SELECT')
    OR has_table_privilege('authenticated', 'public.team_invites', 'SELECT')
    OR has_table_privilege('authenticated', 'public.team_invites', 'INSERT')
    OR has_table_privilege('authenticated', 'public.team_invites', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.team_invites', 'DELETE')
    OR has_table_privilege('authenticated', 'public.team_members', 'INSERT')
    OR has_table_privilege('authenticated', 'public.team_members', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.team_members', 'DELETE')
    OR has_table_privilege('anon', 'public.team_invites', 'SELECT')
    OR has_table_privilege('anon', 'public.team_invites', 'INSERT')
    OR has_table_privilege('anon', 'public.team_invites', 'UPDATE')
    OR has_table_privilege('anon', 'public.team_invites', 'DELETE')
    OR has_table_privilege('anon', 'public.team_members', 'SELECT')
    OR has_table_privilege('anon', 'public.team_members', 'INSERT')
    OR has_table_privilege('anon', 'public.team_members', 'UPDATE')
    OR has_table_privilege('anon', 'public.team_members', 'DELETE')
    OR has_table_privilege('anon', 'public.weeks', 'SELECT')
    OR has_table_privilege('anon', 'public.weeks', 'INSERT')
    OR has_table_privilege('anon', 'public.weeks', 'UPDATE')
    OR has_table_privilege('anon', 'public.weeks', 'DELETE')
    OR has_table_privilege('anon', 'public.orders', 'SELECT')
    OR has_table_privilege('anon', 'public.orders', 'INSERT')
    OR has_table_privilege('anon', 'public.orders', 'UPDATE')
    OR has_table_privilege('anon', 'public.orders', 'DELETE')
  THEN
    RAISE EXCEPTION 'Unexpected anon or authenticated table privileges remain after applying the intended grants';
  END IF;
END;
$$;

COMMIT;
NOTIFY pgrst, 'reload schema';
