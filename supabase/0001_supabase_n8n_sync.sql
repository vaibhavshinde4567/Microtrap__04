-- MicroTrap: Supabase <-> n8n synchronisation (additive; run AFTER 0000_baseline.sql)
-- Safe to re-run: every statement is idempotent.

-- 1. Event queue (reuses automation_events) + error log
ALTER TABLE automation_events ADD COLUMN IF NOT EXISTS dedupe_key text;
ALTER TABLE automation_events ADD COLUMN IF NOT EXISTS claimed_at timestamp;
ALTER TABLE automation_events ADD COLUMN IF NOT EXISTS next_retry_at timestamp;
ALTER TABLE automation_events ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app';
CREATE UNIQUE INDEX IF NOT EXISTS ae_dedupe_key_uidx ON automation_events (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ae_queue_idx ON automation_events (processing_status, next_retry_at) WHERE source = 'db';

CREATE TABLE IF NOT EXISTS automation_errors (
  id serial PRIMARY KEY,
  workflow text NOT NULL,
  event_id integer REFERENCES automation_events(id),
  account_id integer REFERENCES users(id),
  filter_id integer REFERENCES filters(id),
  message text NOT NULL,
  details json,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aerr_account_idx ON automation_errors (account_id, created_at DESC);

-- 2. AI flow-health prediction columns (reuses ai_analyses)
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'general';
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS health_status text;
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS confidence double precision;
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS source_event_id integer REFERENCES automation_events(id);
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS baseline_flow double precision;
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS latest_flow double precision;
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS flow_difference double precision;
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS readings_analysed integer;
CREATE UNIQUE INDEX IF NOT EXISTS ai_source_event_uidx ON ai_analyses (source_event_id, kind) WHERE source_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_filter_kind_idx ON ai_analyses (filter_id, kind, created_at DESC);

-- 3. Notifications (reuses filter_alerts)
ALTER TABLE filter_alerts ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app';
ALTER TABLE filter_alerts ADD COLUMN IF NOT EXISTS cycle_id integer;
ALTER TABLE filter_alerts ADD COLUMN IF NOT EXISTS analysis_id integer REFERENCES ai_analyses(id);
ALTER TABLE filter_alerts ADD COLUMN IF NOT EXISTS resolved_by text;
CREATE UNIQUE INDEX IF NOT EXISTS fa_open_automation_uidx ON filter_alerts (filter_id, alert_type)
  WHERE resolved = false AND alert_type IN ('ai_clogging_warning','collection_due','chamber_cleaning_due');

-- 4. Microfibre collection cycles (ESTIMATE = operating time x configured rate)
CREATE TABLE IF NOT EXISTS collection_cycles (
  id serial PRIMARY KEY,
  filter_id integer NOT NULL REFERENCES filters(id),
  user_id integer NOT NULL REFERENCES users(id),
  started_at timestamp NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active',
  accumulation_rate_g_per_hour double precision,
  threshold_g double precision,
  operating_seconds double precision NOT NULL DEFAULT 0,
  estimated_accumulation_g double precision NOT NULL DEFAULT 0,
  last_accrued_at timestamp NOT NULL DEFAULT now(),
  chamber_cleaned_at timestamp,
  fibres_collected_at timestamp,
  closed_at timestamp,
  closed_estimated_g double precision,
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cc_one_open_per_filter_uidx ON collection_cycles (filter_id) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS cc_user_idx ON collection_cycles (user_id, started_at DESC);

-- 5. Database -> event queue triggers
CREATE OR REPLACE FUNCTION mt_enqueue_event(p_type text, p_dedupe text, p_account int, p_filter int, p_payload json)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO automation_events (event_code, event_type, account_id, filter_id, payload, processing_status, source, dedupe_key)
  VALUES ('EVT-' || upper(substr(md5(p_dedupe), 1, 12)), p_type, p_account, p_filter, p_payload, 'pending', 'db', p_dedupe)
  ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION mt_on_flow_reading() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.filter_id IS NULL THEN RETURN NEW; END IF;
  PERFORM mt_enqueue_event(
    'flow_reading_received',
    'flow:' || NEW.filter_id || ':' || floor(extract(epoch FROM NEW.recorded_at) / 600)::bigint,
    NEW.user_id, NEW.filter_id,
    json_build_object('readingId', NEW.id, 'filterId', NEW.filter_id, 'userId', NEW.user_id,
                      'flow', NEW.flow, 'recordedAt', NEW.recorded_at));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_flow_reading_event ON flow_readings;
CREATE TRIGGER trg_flow_reading_event AFTER INSERT ON flow_readings FOR EACH ROW EXECUTE FUNCTION mt_on_flow_reading();

CREATE OR REPLACE FUNCTION mt_on_chamber_cleaned() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.chamber_emptied_confirmed THEN
    PERFORM mt_enqueue_event('chamber_cleaned', 'chamber:' || NEW.id, NEW.account_id, NEW.filter_id,
      json_build_object('step', 'chamber', 'sourceId', NEW.id, 'userId', NEW.account_id, 'filterId', NEW.filter_id, 'confirmedAt', NEW.cleaning_timestamp));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_chamber_cleaned_event ON chamber_cleaning_events;
CREATE TRIGGER trg_chamber_cleaned_event AFTER INSERT ON chamber_cleaning_events FOR EACH ROW EXECUTE FUNCTION mt_on_chamber_cleaned();

CREATE OR REPLACE FUNCTION mt_on_fibres_collected() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.filter_id IS NOT NULL THEN
    PERFORM mt_enqueue_event('fibres_collected', 'fibres:' || NEW.id, NEW.user_id, NEW.filter_id,
      json_build_object('step', 'fibres', 'sourceId', NEW.id, 'userId', NEW.user_id, 'filterId', NEW.filter_id, 'confirmedAt', NEW.updated_at));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_fibres_collected_event ON recovery_records;
CREATE TRIGGER trg_fibres_collected_event AFTER INSERT ON recovery_records FOR EACH ROW EXECUTE FUNCTION mt_on_fibres_collected();

-- 6. Queue functions for n8n
CREATE OR REPLACE FUNCTION mt_claim_events(p_limit int, p_types text[])
RETURNS SETOF automation_events LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE automation_events e SET processing_status = 'processing', claimed_at = now()
  WHERE e.id IN (
    SELECT id FROM automation_events
    WHERE source = 'db' AND event_type = ANY (p_types)
      AND ( (processing_status IN ('pending','retry_scheduled') AND (next_retry_at IS NULL OR next_retry_at <= now()))
         OR (processing_status = 'processing' AND claimed_at < now() - interval '10 minutes') )
    ORDER BY id LIMIT p_limit FOR UPDATE SKIP LOCKED)
  RETURNING e.*;
$$;

CREATE OR REPLACE FUNCTION mt_complete_event(p_id int, p_ok boolean, p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_retry int;
BEGIN
  IF p_ok THEN
    UPDATE automation_events SET processing_status = 'processed', processed_at = now(), error_message = NULL WHERE id = p_id;
  ELSE
    UPDATE automation_events SET retry_count = retry_count + 1, error_message = p_error WHERE id = p_id RETURNING retry_count INTO v_retry;
    IF v_retry >= 5 THEN
      UPDATE automation_events SET processing_status = 'failed' WHERE id = p_id;
    ELSE
      UPDATE automation_events SET processing_status = 'retry_scheduled',
        next_retry_at = now() + make_interval(mins => power(2, v_retry)::int) WHERE id = p_id;
    END IF;
  END IF;
END $$;

-- 7. Collection accumulation (idempotent). Operating time = gap between consecutive readings while flow > 0, each gap capped at 120 s.
CREATE OR REPLACE FUNCTION mt_accrue_collection(p_filter_id int)
RETURNS collection_cycles LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c collection_cycles; v_sec double precision; v_last timestamp; v_user int;
BEGIN
  SELECT * INTO c FROM collection_cycles WHERE filter_id = p_filter_id AND status <> 'closed' FOR UPDATE;
  IF NOT FOUND THEN
    SELECT user_id INTO v_user FROM filters WHERE id = p_filter_id;
    IF v_user IS NULL THEN RAISE EXCEPTION 'filter % has no owner', p_filter_id; END IF;
    INSERT INTO collection_cycles (filter_id, user_id) VALUES (p_filter_id, v_user) ON CONFLICT DO NOTHING;
    SELECT * INTO c FROM collection_cycles WHERE filter_id = p_filter_id AND status <> 'closed' FOR UPDATE;
  END IF;

  SELECT coalesce(sum(least(extract(epoch FROM (recorded_at - prev_at)), 120)) FILTER (WHERE flow > 0 AND recorded_at > c.last_accrued_at AND prev_at IS NOT NULL), 0),
         max(recorded_at)
    INTO v_sec, v_last
  FROM (SELECT recorded_at, flow, lag(recorded_at) OVER (ORDER BY recorded_at, id) AS prev_at
        FROM flow_readings WHERE filter_id = p_filter_id AND recorded_at >= c.last_accrued_at) t;

  UPDATE collection_cycles SET
    operating_seconds = operating_seconds + v_sec,
    estimated_accumulation_g = CASE WHEN accumulation_rate_g_per_hour IS NULL THEN 0
                                    ELSE (operating_seconds + v_sec) / 3600.0 * accumulation_rate_g_per_hour END,
    last_accrued_at = greatest(last_accrued_at, coalesce(v_last, last_accrued_at)),
    updated_at = now()
  WHERE id = c.id RETURNING * INTO c;
  RETURN c;
END $$;

-- 8. Confirmation: partial confirmations never reset the counter
CREATE OR REPLACE FUNCTION mt_apply_confirmation(p_user_id int, p_filter_id int, p_step text, p_confirmed_at timestamp)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c collection_cycles; v_owner int; v_closed boolean := false; v_new int;
BEGIN
  IF p_step NOT IN ('chamber','fibres') THEN RAISE EXCEPTION 'invalid step %', p_step; END IF;
  SELECT user_id INTO v_owner FROM filters WHERE id = p_filter_id;
  IF v_owner IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'user % does not own filter %', p_user_id, p_filter_id; END IF;

  PERFORM mt_accrue_collection(p_filter_id);
  SELECT * INTO c FROM collection_cycles WHERE filter_id = p_filter_id AND status <> 'closed' FOR UPDATE;

  IF p_confirmed_at < c.started_at THEN
    RETURN json_build_object('applied', false, 'reason', 'confirmation predates current cycle', 'cycleId', c.id);
  END IF;

  IF p_step = 'chamber' THEN UPDATE collection_cycles SET chamber_cleaned_at = coalesce(chamber_cleaned_at, p_confirmed_at) WHERE id = c.id;
  ELSE UPDATE collection_cycles SET fibres_collected_at = coalesce(fibres_collected_at, p_confirmed_at) WHERE id = c.id; END IF;
  SELECT * INTO c FROM collection_cycles WHERE id = c.id;

  IF c.chamber_cleaned_at IS NOT NULL AND c.fibres_collected_at IS NOT NULL THEN
    UPDATE collection_cycles SET status = 'closed', closed_at = now(), closed_estimated_g = estimated_accumulation_g, updated_at = now() WHERE id = c.id;
    INSERT INTO collection_cycles (filter_id, user_id, accumulation_rate_g_per_hour, threshold_g)
      VALUES (c.filter_id, c.user_id, c.accumulation_rate_g_per_hour, c.threshold_g) RETURNING id INTO v_new;
    UPDATE filter_alerts SET resolved = true, resolved_at = now(), resolved_by = 'user_confirmation'
      WHERE filter_id = p_filter_id AND resolved = false AND alert_type IN ('collection_due','chamber_cleaning_due');
    v_closed := true;
  ELSE
    UPDATE collection_cycles SET status = 'awaiting_confirmation', updated_at = now() WHERE id = c.id;
  END IF;
  RETURN json_build_object('applied', true, 'cycleClosed', v_closed, 'cycleId', c.id, 'newCycleId', v_new,
                           'chamberCleaned', c.chamber_cleaned_at IS NOT NULL, 'fibresCollected', c.fibres_collected_at IS NOT NULL);
END $$;

-- 9. Notification helper: one open notification per (device, type)
CREATE OR REPLACE FUNCTION mt_raise_alert(p_filter_id int, p_type text, p_severity text, p_title text, p_message text,
                                          p_cycle_id int DEFAULT NULL, p_analysis_id int DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user int; v_id int;
BEGIN
  SELECT user_id INTO v_user FROM filters WHERE id = p_filter_id;
  IF v_user IS NULL THEN RAISE EXCEPTION 'filter % has no owner', p_filter_id; END IF;
  INSERT INTO filter_alerts (user_id, filter_id, alert_type, severity, title, message, source, cycle_id, analysis_id)
  VALUES (v_user, p_filter_id, p_type, p_severity, p_title, p_message, 'n8n', p_cycle_id, p_analysis_id)
  ON CONFLICT (filter_id, alert_type) WHERE resolved = false AND alert_type IN ('ai_clogging_warning','collection_due','chamber_cleaning_due')
  DO NOTHING RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION mt_enqueue_event, mt_claim_events, mt_complete_event, mt_accrue_collection,
                       mt_apply_confirmation, mt_raise_alert FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mt_claim_events, mt_complete_event, mt_accrue_collection,
                          mt_apply_confirmation, mt_raise_alert TO service_role;

-- 10. Security: RLS on EVERY public table
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION mt_uid() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT nullif(auth.jwt() ->> 'app_user_id', '')::integer $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('flow_readings','user_id'), ('filter_alerts','user_id'), ('collection_cycles','user_id'),
    ('notification_deliveries','account_id'), ('automation_events','account_id'),
    ('automation_errors','account_id'), ('chamber_cleaning_events','account_id'),
    ('filter_cleaning_events','account_id'), ('recovery_records','user_id'), ('filters','user_id')
  ) AS v(tbl, col) LOOP
    EXECUTE format('DROP POLICY IF EXISTS mt_owner_read ON public.%I', r.tbl);
    EXECUTE format('CREATE POLICY mt_owner_read ON public.%I FOR SELECT TO authenticated USING (%I = mt_uid())', r.tbl, r.col);
  END LOOP;
END $$;

DROP POLICY IF EXISTS mt_owner_read ON ai_analyses;
CREATE POLICY mt_owner_read ON ai_analyses FOR SELECT TO authenticated USING (scope = 'user' AND account_id = mt_uid());

DROP POLICY IF EXISTS mt_owner_read ON filter_maintenance_status;
CREATE POLICY mt_owner_read ON filter_maintenance_status FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM filters f WHERE f.id = filter_id AND f.user_id = mt_uid()));

-- 11. Realtime
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['flow_readings','filter_alerts','ai_analyses','collection_cycles',
                           'notification_deliveries','automation_events','automation_errors','filters',
                           'chamber_cleaning_events','recovery_records'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
