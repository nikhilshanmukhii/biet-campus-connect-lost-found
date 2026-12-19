-- BIET Campus Connect — Safe Self-Onboarding for Verified Google OAuth Users
-- Automatically creates a STUDENT / ACTIVE profile in public.users when a verified
-- Google OAuth user (email_confirmed_at IS NOT NULL) signs in with @gmail.com or @bietdvg.edu.
--
-- Security guarantees:
--   - Forces role_code = 'STUDENT' and status = 'ACTIVE' (never trusts user/app metadata for role/status).
--   - Enforces pilot_config.max_campus_accounts (advisory-locked; skips if capacity is reached).
--   - Generates placeholder institutional_id ('STU-<8 hex chars from auth UID>').
--   - Skips if public.users already has a row for auth_user_id or email (never overwrites SYSTEM_OWNER, ADMIN, or INVITED users).

CREATE OR REPLACE FUNCTION public.biet_auto_onboard_google_student()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email          text;
  v_is_google      boolean := false;
  v_allowed_raw    text;
  v_domain_ok      boolean := false;
  v_max_campus     integer := 26;
  v_current_count  integer := 0;
  v_full_name      text;
  v_inst_id        text;
BEGIN
  -- Require confirmed email
  IF NEW.email_confirmed_at IS NULL OR NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  -- Require Google OAuth provider (do not auto-activate email/password invite signups)
  v_is_google :=
    lower(coalesce(NEW.raw_app_meta_data->>'provider', '')) = 'google'
    OR (coalesce(NEW.raw_app_meta_data->'providers', '[]'::jsonb) ? 'google');
  IF NOT v_is_google THEN
    RETURN NEW;
  END IF;

  v_email := lower(btrim(NEW.email));
  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  -- Never overwrite existing SYSTEM_OWNER, ADMIN, staff, invited, or student profile
  IF EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.auth_user_id = NEW.id
       OR lower(u.email) = v_email
  ) THEN
    RETURN NEW;
  END IF;

  -- Serialize capacity check + insert against concurrent signups
  PERFORM pg_advisory_xact_lock(72491026);

  SELECT max_campus_accounts, coalesce(allowed_email_domain, 'bietdvg.edu')
    INTO v_max_campus, v_allowed_raw
  FROM public.pilot_config
  WHERE id = 1;

  v_max_campus := coalesce(v_max_campus, 26);

  -- Allow @bietdvg.edu, @gmail.com, plus any comma-separated domains in pilot_config.allowed_email_domain
  v_domain_ok :=
    v_email LIKE '%@bietdvg.edu'
    OR v_email LIKE '%@gmail.com'
    OR EXISTS (
      SELECT 1
      FROM unnest(string_to_array(lower(coalesce(v_allowed_raw, '')), ',')) AS d(dom)
      WHERE btrim(ltrim(btrim(d.dom), '@')) <> ''
        AND v_email LIKE '%@' || btrim(ltrim(btrim(d.dom), '@'))
    );
  IF NOT v_domain_ok THEN
    RETURN NEW;
  END IF;

  -- Enforce pilot_config.max_campus_accounts
  SELECT count(*)::integer
    INTO v_current_count
  FROM public.users
  WHERE status IN ('ACTIVE', 'INVITED');

  IF v_current_count >= v_max_campus THEN
    RETURN NEW;
  END IF;

  v_full_name := coalesce(
    nullif(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(NEW.raw_user_meta_data->>'name'), ''),
    split_part(v_email, '@', 1)
  );
  v_inst_id := 'STU-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 8));

  INSERT INTO public.users (
    id,
    auth_user_id,
    institutional_id,
    full_name,
    email,
    department,
    role_code,
    status,
    activated_at
  ) VALUES (
    'u-' || gen_random_uuid()::text,
    NEW.id,
    v_inst_id,
    v_full_name,
    v_email,
    'Pending USN Verification',
    'STUDENT',
    'ACTIVE',
    now()
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.biet_auto_onboard_google_student() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_biet_auto_onboard_google_student ON auth.users;
CREATE TRIGGER trg_biet_auto_onboard_google_student
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.biet_auto_onboard_google_student();
