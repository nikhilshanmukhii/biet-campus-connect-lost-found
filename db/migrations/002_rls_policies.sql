-- BIET Campus Connect — Lost & Found Module v1.0
-- Row Level Security (RLS), Explicit Grants & Supporting Tables

-- Supporting table to track unclaimed-item reminder dispatches without duplicate alerts
CREATE TABLE IF NOT EXISTS item_reminder_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    reminder_config_id INT NOT NULL REFERENCES reminder_configurations(id) ON DELETE CASCADE,
    dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    triggered_by UUID REFERENCES users(id),
    notes TEXT,
    UNIQUE (item_id, reminder_config_id)
);

-- Non-superuser application role for enforcing RLS and explicit table grants
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'biet_app') THEN
        CREATE ROLE biet_app NOINHERIT NOLOGIN;
    END IF;
END
$$;

-- Helper functions reading transaction-local session context
CREATE OR REPLACE FUNCTION app_user_id() RETURNS UUID AS $$
BEGIN
    RETURN NULLIF(current_setting('app.user_id', true), '')::UUID;
EXCEPTION WHEN invalid_text_representation THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_role_code() RETURNS VARCHAR(32) AS $$
BEGIN
    RETURN COALESCE(NULLIF(current_setting('app.role_code', true), ''), 'ANONYMOUS');
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_is_admin() RETURNS BOOLEAN AS $$
BEGIN
    RETURN app_role_code() IN ('ADMIN', 'SYSTEM_OWNER');
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_is_system_owner() RETURNS BOOLEAN AS $$
BEGIN
    RETURN app_role_code() = 'SYSTEM_OWNER';
END;
$$ LANGUAGE plpgsql STABLE;

-- Controlled display-name lookup without exposing phone/email PII
CREATE OR REPLACE FUNCTION app_display_name(p_user_id UUID) RETURNS TEXT AS $$
DECLARE
    v_name TEXT;
BEGIN
    SELECT full_name INTO v_name FROM users WHERE id = p_user_id;
    RETURN v_name;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION app_user_role_code(p_user_id UUID) RETURNS TEXT AS $$
DECLARE
    v_code TEXT;
BEGIN
    SELECT r.code INTO v_code
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = p_user_id;
    RETURN v_code;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- Explicit Grants (Notice: NO UPDATE/DELETE on custody_history or admin_activity_logs)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM biet_app;
GRANT USAGE ON SCHEMA public TO biet_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO biet_app;

GRANT SELECT ON roles, permissions, role_permissions TO biet_app;
GRANT SELECT, INSERT, UPDATE ON users TO biet_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON categories, campus_locations, storage_locations, reminder_configurations TO biet_app;
GRANT SELECT, INSERT, UPDATE ON lost_reports, found_reports, items, claims, evidence_files, private_messages, notifications TO biet_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON private_ownership_clues, item_reminder_dispatches TO biet_app;
GRANT SELECT, INSERT ON physical_receipts, collection_records TO biet_app;
GRANT SELECT, INSERT ON custody_history, admin_activity_logs TO biet_app;

-- Enable Row Level Security across sensitive tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminder_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE lost_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE found_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_ownership_clues ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE custody_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_reminder_dispatches ENABLE ROW LEVEL SECURITY;

-- Drop existing policies cleanly so migration is idempotent
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END
$$;

-- USERS policies
CREATE POLICY users_select ON users FOR SELECT
    USING (
        app_is_admin()
        OR id = app_user_id()
        OR current_setting('app.auth_lookup', true) = '1'
    );

CREATE POLICY users_update ON users FOR UPDATE
    USING (app_is_admin() OR id = app_user_id())
    WITH CHECK (app_is_admin() OR id = app_user_id());

CREATE POLICY users_insert ON users FOR INSERT
    WITH CHECK (app_is_admin() OR current_setting('app.auth_lookup', true) = '1');

-- CONFIGURABLE LOOKUP TABLES
CREATE POLICY categories_select ON categories FOR SELECT USING (TRUE);
CREATE POLICY categories_admin_write ON categories FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());

CREATE POLICY campus_locations_select ON campus_locations FOR SELECT USING (TRUE);
CREATE POLICY campus_locations_admin_write ON campus_locations FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());

CREATE POLICY storage_locations_select ON storage_locations FOR SELECT
    USING (app_is_admin());
CREATE POLICY storage_locations_admin_write ON storage_locations FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());

CREATE POLICY reminder_configs_select ON reminder_configurations FOR SELECT
    USING (app_is_admin());
CREATE POLICY reminder_configs_admin_write ON reminder_configurations FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());

-- LOST REPORTS
CREATE POLICY lost_reports_select ON lost_reports FOR SELECT
    USING (
        app_is_admin()
        OR reporter_id = app_user_id()
        OR (app_user_id() IS NOT NULL AND report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED'))
    );
CREATE POLICY lost_reports_insert ON lost_reports FOR INSERT
    WITH CHECK (app_is_admin() OR reporter_id = app_user_id());
CREATE POLICY lost_reports_update ON lost_reports FOR UPDATE
    USING (app_is_admin() OR reporter_id = app_user_id())
    WITH CHECK (app_is_admin() OR reporter_id = app_user_id());

-- FOUND REPORTS
CREATE POLICY found_reports_select ON found_reports FOR SELECT
    USING (
        app_is_admin()
        OR finder_id = app_user_id()
        OR (app_user_id() IS NOT NULL AND report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED', 'CLOSED'))
    );
CREATE POLICY found_reports_insert ON found_reports FOR INSERT
    WITH CHECK (app_is_admin() OR finder_id = app_user_id());
CREATE POLICY found_reports_update ON found_reports FOR UPDATE
    USING (app_is_admin() OR finder_id = app_user_id())
    WITH CHECK (app_is_admin() OR finder_id = app_user_id());

-- ITEMS
CREATE POLICY items_select ON items FOR SELECT
    USING (
        app_is_admin()
        OR (app_user_id() IS NOT NULL AND is_public_listed = TRUE)
        OR EXISTS (SELECT 1 FROM found_reports fr WHERE fr.id = items.found_report_id AND fr.finder_id = app_user_id())
        OR EXISTS (SELECT 1 FROM claims c WHERE c.item_id = items.id AND c.claimant_id = app_user_id())
    );
CREATE POLICY items_insert ON items FOR INSERT
    WITH CHECK (
        app_is_admin()
        OR (app_user_id() IS NOT NULL AND registration_source = 'ONLINE_FOUND_REPORT' AND custody_status = 'AWAITING_DEPOSIT')
    );
CREATE POLICY items_update ON items FOR UPDATE
    USING (
        app_is_admin()
        OR EXISTS (
            SELECT 1 FROM found_reports fr
            WHERE fr.id = items.found_report_id
              AND fr.finder_id = app_user_id()
              AND items.custody_status = 'AWAITING_DEPOSIT'
        )
    )
    WITH CHECK (
        app_is_admin()
        OR (
            custody_status IN ('AWAITING_DEPOSIT', 'CANCELLED_NOT_DEPOSITED')
            AND EXISTS (
                SELECT 1 FROM found_reports fr
                WHERE fr.id = items.found_report_id AND fr.finder_id = app_user_id()
            )
        )
    );

-- PRIVATE OWNERSHIP CLUES (Strictly Admin Only)
CREATE POLICY private_clues_admin_only ON private_ownership_clues FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());

-- CLAIMS (Owner or Admin only)
CREATE POLICY claims_select ON claims FOR SELECT
    USING (app_is_admin() OR claimant_id = app_user_id());
CREATE POLICY claims_insert ON claims FOR INSERT
    WITH CHECK (claimant_id = app_user_id());
CREATE POLICY claims_update ON claims FOR UPDATE
    USING (app_is_admin() OR claimant_id = app_user_id())
    WITH CHECK (app_is_admin() OR claimant_id = app_user_id());

-- EVIDENCE FILES
CREATE POLICY evidence_files_select ON evidence_files FOR SELECT
    USING (
        app_is_admin()
        OR owner_user_id = app_user_id()
        OR (visibility = 'PUBLIC_SAFE' AND (app_user_id() IS NOT NULL OR current_setting('app.public_asset', true) = '1'))
    );
CREATE POLICY evidence_files_insert ON evidence_files FOR INSERT
    WITH CHECK (app_is_admin() OR owner_user_id = app_user_id());
CREATE POLICY evidence_files_update ON evidence_files FOR UPDATE
    USING (app_is_admin() OR owner_user_id = app_user_id())
    WITH CHECK (app_is_admin() OR owner_user_id = app_user_id());

-- PHYSICAL RECEIPTS
CREATE POLICY physical_receipts_select ON physical_receipts FOR SELECT
    USING (
        app_is_admin()
        OR EXISTS (
            SELECT 1 FROM items i
            JOIN found_reports fr ON fr.id = i.found_report_id
            WHERE i.id = physical_receipts.item_id AND fr.finder_id = app_user_id()
        )
    );
CREATE POLICY physical_receipts_insert ON physical_receipts FOR INSERT
    WITH CHECK (app_is_admin());

-- CUSTODY HISTORY (Append-only)
CREATE POLICY custody_history_select ON custody_history FOR SELECT
    USING (
        app_is_admin()
        OR EXISTS (
            SELECT 1 FROM items i
            JOIN found_reports fr ON fr.id = i.found_report_id
            WHERE i.id = custody_history.item_id AND fr.finder_id = app_user_id()
        )
        OR EXISTS (
            SELECT 1 FROM claims c
            WHERE c.item_id = custody_history.item_id AND c.claimant_id = app_user_id()
        )
    );
CREATE POLICY custody_history_insert ON custody_history FOR INSERT
    WITH CHECK (
        app_is_admin()
        OR (
            actor_user_id = app_user_id()
            AND event_type IN ('ONLINE_FOUND_REPORT_CREATED', 'FOUND_REPORT_WITHDRAWN')
            AND to_status IN ('AWAITING_DEPOSIT', 'CANCELLED_NOT_DEPOSITED')
        )
    );

-- COLLECTION RECORDS
CREATE POLICY collection_records_select ON collection_records FOR SELECT
    USING (app_is_admin() OR recipient_user_id = app_user_id());
CREATE POLICY collection_records_insert ON collection_records FOR INSERT
    WITH CHECK (app_is_admin());

-- PRIVATE MESSAGES
CREATE POLICY private_messages_select ON private_messages FOR SELECT
    USING (
        app_is_admin()
        OR EXISTS (SELECT 1 FROM claims c WHERE c.id = private_messages.claim_id AND c.claimant_id = app_user_id())
    );
CREATE POLICY private_messages_insert ON private_messages FOR INSERT
    WITH CHECK (
        sender_user_id = app_user_id()
        AND (
            app_is_admin()
            OR EXISTS (SELECT 1 FROM claims c WHERE c.id = private_messages.claim_id AND c.claimant_id = app_user_id())
        )
    );
CREATE POLICY private_messages_update ON private_messages FOR UPDATE
    USING (
        app_is_admin()
        OR EXISTS (SELECT 1 FROM claims c WHERE c.id = private_messages.claim_id AND c.claimant_id = app_user_id())
    )
    WITH CHECK (
        app_is_admin()
        OR EXISTS (SELECT 1 FROM claims c WHERE c.id = private_messages.claim_id AND c.claimant_id = app_user_id())
    );

-- NOTIFICATIONS
CREATE POLICY notifications_select ON notifications FOR SELECT
    USING (app_is_admin() OR user_id = app_user_id());
CREATE POLICY notifications_insert ON notifications FOR INSERT
    WITH CHECK (app_user_id() IS NOT NULL OR app_is_admin());
CREATE POLICY notifications_update ON notifications FOR UPDATE
    USING (app_is_admin() OR user_id = app_user_id())
    WITH CHECK (app_is_admin() OR user_id = app_user_id());

-- ADMIN ACTIVITY LOGS (Strictly Admin Only, Append-Only)
CREATE POLICY admin_activity_logs_select ON admin_activity_logs FOR SELECT
    USING (app_is_admin());
CREATE POLICY admin_activity_logs_insert ON admin_activity_logs FOR INSERT
    WITH CHECK (app_is_admin());

-- ITEM REMINDER DISPATCHES
CREATE POLICY item_reminder_dispatches_admin ON item_reminder_dispatches FOR ALL
    USING (app_is_admin()) WITH CHECK (app_is_admin());
