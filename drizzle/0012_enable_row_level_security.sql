-- The app connects as the table owner, which bypasses RLS. Enabling it with no policies closes
-- the tables to every other role, including Supabase's public anon and authenticated roles.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
