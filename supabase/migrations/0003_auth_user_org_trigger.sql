-- PayLedger Auth Registration Trigger
-- Automatically creates an organization and owner profile when a user registers.
-- Also backfills any existing auth.users missing a public.users row.

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_full_name TEXT;
  v_org_name TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE id = NEW.id) THEN
    RETURN NEW;
  END IF;

  v_full_name := coalesce(
    nullif(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(NEW.email, 'Owner'), '@', 1)
  );
  v_org_name := coalesce(
    nullif(trim(NEW.raw_user_meta_data ->> 'organization_name'), ''),
    v_full_name || '''s Organization'
  );

  INSERT INTO public.organizations (name, currency)
  VALUES (v_org_name, 'PKR')
  RETURNING id INTO v_org_id;

  INSERT INTO public.users (id, organization_id, email, full_name, role, is_active)
  VALUES (NEW.id, v_org_id, coalesce(NEW.email, ''), v_full_name, 'owner', true);

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id)
  VALUES (v_org_id, NEW.id, 'organization.created', 'organization', v_org_id);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Backfill existing auth users that do not yet belong to an organization
DO $$
DECLARE
  u RECORD;
  v_org_id UUID;
  v_full_name TEXT;
BEGIN
  FOR u IN
    SELECT au.id, au.email, au.raw_user_meta_data
    FROM auth.users au
    LEFT JOIN public.users pu ON pu.id = au.id
    WHERE pu.id IS NULL
  LOOP
    v_full_name := coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(u.email, 'Owner'), '@', 1)
    );

    INSERT INTO public.organizations (name, currency)
    VALUES (v_full_name || '''s Organization', 'PKR')
    RETURNING id INTO v_org_id;

    INSERT INTO public.users (id, organization_id, email, full_name, role, is_active)
    VALUES (u.id, v_org_id, coalesce(u.email, ''), v_full_name, 'owner', true);
  END LOOP;
END;
$$;
