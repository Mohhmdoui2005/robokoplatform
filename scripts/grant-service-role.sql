-- Grant service_role all privileges on competition tables
-- Run this in Supabase Dashboard → SQL Editor

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Also grant usage on schemas
GRANT USAGE ON SCHEMA public TO service_role;

-- Verify grants
SELECT grantee, table_name, privilege_type 
FROM information_schema.table_privileges 
WHERE grantee = 'service_role' AND table_schema = 'public'
ORDER BY table_name, privilege_type;