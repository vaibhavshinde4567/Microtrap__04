-- =========================================================================
-- MICROTRAP SUPABASE DATABASE SCHEMAS & RLS SECURITY POLICIES
-- Zero-Cost Initial Version: Logically separated schemas within 1 project
-- =========================================================================

CREATE SCHEMA IF NOT EXISTS user_data;
CREATE SCHEMA IF NOT EXISTS manufacturer_data;
CREATE SCHEMA IF NOT EXISTS government_data;
CREATE SCHEMA IF NOT EXISTS shared_registry;
CREATE SCHEMA IF NOT EXISTS automation_data;

-- 1. SHARED REGISTRY (Filters & Device Mappings)
CREATE TABLE IF NOT EXISTS shared_registry.filters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filter_id TEXT UNIQUE NOT NULL, -- e.g. DEV-001
  model_name TEXT DEFAULT 'MicroTrap Standard Pro',
  claim_code TEXT UNIQUE,
  is_claimed BOOLEAN DEFAULT false,
  claimed_by_account_id UUID,
  firmware_version TEXT DEFAULT 'v1.2.0',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. USER DATA SCHEMA
CREATE TABLE IF NOT EXISTS user_data.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  account_code TEXT UNIQUE NOT NULL, -- e.g. MT-U-001
  full_name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_data.filter_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES user_data.profiles(id) ON DELETE CASCADE,
  filter_id UUID REFERENCES shared_registry.filters(id) ON DELETE CASCADE,
  linked_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(account_id, filter_id)
);

CREATE TABLE IF NOT EXISTS user_data.cleanings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES user_data.profiles(id),
  filter_id UUID REFERENCES shared_registry.filters(id),
  cleaning_date TIMESTAMPTZ DEFAULT now(),
  cleaning_status TEXT DEFAULT 'completed',
  source TEXT DEFAULT 'user_app',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_data.chamber_maintenances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES user_data.profiles(id),
  filter_id UUID REFERENCES shared_registry.filters(id),
  chamber_status TEXT DEFAULT 'cleaning_completed',
  cycles_since_cleaning INT DEFAULT 0,
  cleaned_at TIMESTAMPTZ DEFAULT now(),
  weight_grams NUMERIC(6,2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. MANUFACTURER DATA SCHEMA
CREATE TABLE IF NOT EXISTS manufacturer_data.organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_code TEXT UNIQUE NOT NULL, -- e.g. MT-MFG-001
  company_name TEXT NOT NULL,
  industry_category TEXT,
  contact_person TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS manufacturer_data.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES manufacturer_data.organisations(id) ON DELETE CASCADE,
  auth_user_id UUID REFERENCES auth.users(id),
  employee_email TEXT UNIQUE NOT NULL,
  designation TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS manufacturer_data.installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES manufacturer_data.organisations(id) ON DELETE CASCADE,
  filter_id UUID REFERENCES shared_registry.filters(id),
  factory_location TEXT,
  installed_at TIMESTAMPTZ DEFAULT now()
);

-- 4. GOVERNMENT DATA SCHEMA (Strongest Isolation)
CREATE TABLE IF NOT EXISTS government_data.organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gov_code TEXT UNIQUE NOT NULL, -- e.g. MT-GOV-001
  org_name TEXT NOT NULL,
  dept_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS government_data.officers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gov_org_id UUID REFERENCES government_data.organisations(id) ON DELETE CASCADE,
  auth_user_id UUID REFERENCES auth.users(id),
  officer_email TEXT UNIQUE NOT NULL,
  designation TEXT DEFAULT 'Senior Environmental Engineer',
  mfa_enabled BOOLEAN DEFAULT true,
  status TEXT DEFAULT 'verified',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS government_data.environmental_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT UNIQUE NOT NULL, -- e.g. REP-2026-001
  filter_id UUID REFERENCES shared_registry.filters(id),
  batch_id TEXT,
  report_period TEXT,
  summary_data JSONB,
  checksum_sha256 TEXT,
  storage_path TEXT,
  version INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. AUTOMATION DATA SCHEMA (n8n Event Queue & Collections)
CREATE TABLE IF NOT EXISTS automation_data.collection_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL, -- e.g. MB-0001
  account_id UUID REFERENCES user_data.profiles(id),
  filter_id UUID REFERENCES shared_registry.filters(id),
  user_weight_grams NUMERIC(6,2),
  verified_weight_grams NUMERIC(6,2),
  status TEXT DEFAULT 'chamber_cleaning_confirmed',
  collector_id UUID,
  facility_status TEXT DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS automation_data.automation_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  account_id UUID,
  organisation_id UUID,
  filter_id UUID,
  batch_id UUID,
  event_payload JSONB NOT NULL,
  processing_status TEXT DEFAULT 'pending', -- pending, processing, completed, failed, retry_scheduled
  retry_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  processed_at TIMESTAMPTZ
);

-- ROW LEVEL SECURITY (RLS) ENFORCEMENT
ALTER TABLE shared_registry.filters ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data.filter_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data.cleanings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_data.chamber_maintenances ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturer_data.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturer_data.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE government_data.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE government_data.officers ENABLE ROW LEVEL SECURITY;
ALTER TABLE government_data.environmental_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_data.collection_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_data.automation_events ENABLE ROW LEVEL SECURITY;

-- Basic policy grant for authenticated users on user tables
CREATE POLICY "Users view own profile" ON user_data.profiles FOR ALL USING (auth.uid() = id);
CREATE POLICY "Users view own links" ON user_data.filter_links FOR ALL USING (auth.uid() = account_id);
CREATE POLICY "Users view own cleanings" ON user_data.cleanings FOR ALL USING (auth.uid() = account_id);
CREATE POLICY "Users view own maintenance" ON user_data.chamber_maintenances FOR ALL USING (auth.uid() = account_id);
CREATE POLICY "Users view batches" ON automation_data.collection_batches FOR ALL USING (auth.uid() = account_id);

-- Government schema strictly restricted to verified government officers
CREATE POLICY "Gov officers view reports" ON government_data.environmental_reports FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM government_data.officers WHERE auth_user_id = auth.uid() AND status = 'verified'
  )
);
