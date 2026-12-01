-- BIET Campus Connect — Lost & Found Module v1.0
-- Initial PostgreSQL Schema & Append-Only Triggers

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. CORE IDENTITY & RBAC
CREATE TABLE roles (
    id SMALLSERIAL PRIMARY KEY,
    code VARCHAR(32) UNIQUE NOT NULL,
    name VARCHAR(64) NOT NULL,
    interface_target VARCHAR(20) NOT NULL CHECK (interface_target IN ('STUDENT_STAFF', 'ADMIN'))
);

CREATE TABLE permissions (
    id SMALLSERIAL PRIMARY KEY,
    code VARCHAR(64) UNIQUE NOT NULL,
    description TEXT NOT NULL
);

CREATE TABLE role_permissions (
    role_id SMALLINT REFERENCES roles(id) ON DELETE CASCADE,
    permission_id SMALLINT REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institutional_id VARCHAR(64) UNIQUE NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(160) UNIQUE NOT NULL,
    phone VARCHAR(20),
    department VARCHAR(100),
    role_id SMALLINT NOT NULL REFERENCES roles(id),
    password_hash TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CONFIGURABLE MASTER TABLES
CREATE TABLE categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) UNIQUE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE campus_locations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) UNIQUE NOT NULL,
    building_zone VARCHAR(80),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE storage_locations (
    id SERIAL PRIMARY KEY,
    code VARCHAR(40) UNIQUE NOT NULL,
    description VARCHAR(160) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE reminder_configurations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    days_unclaimed INT NOT NULL CHECK (days_unclaimed > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. REPORTS & CENTRAL PHYSICAL ITEMS
CREATE TABLE lost_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_ref VARCHAR(32) UNIQUE NOT NULL,
    reporter_id UUID NOT NULL REFERENCES users(id),
    item_name VARCHAR(150) NOT NULL,
    category_id INT NOT NULL REFERENCES categories(id),
    description TEXT NOT NULL,
    distinctive_details TEXT,
    last_seen_location_id INT NOT NULL REFERENCES campus_locations(id),
    lost_at TIMESTAMPTZ NOT NULL,
    photo_file_id UUID,
    report_status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    duplicate_of_report_id UUID REFERENCES lost_reports(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE found_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_ref VARCHAR(32) UNIQUE NOT NULL,
    finder_id UUID NOT NULL REFERENCES users(id),
    item_name VARCHAR(150) NOT NULL,
    category_id INT NOT NULL REFERENCES categories(id),
    description TEXT NOT NULL,
    found_location_id INT NOT NULL REFERENCES campus_locations(id),
    found_at TIMESTAMPTZ NOT NULL,
    photo_file_id UUID,
    report_status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    duplicate_of_report_id UUID REFERENCES found_reports(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    physical_item_id VARCHAR(32) UNIQUE,
    found_report_id UUID UNIQUE REFERENCES found_reports(id),
    registration_source VARCHAR(20) NOT NULL CHECK (registration_source IN ('ONLINE_FOUND_REPORT', 'ADMIN_MANUAL')),
    item_name VARCHAR(150) NOT NULL,
    category_id INT NOT NULL REFERENCES categories(id),
    public_description TEXT NOT NULL,
    public_photo_file_id UUID,
    found_location_id INT REFERENCES campus_locations(id),
    storage_location_id INT REFERENCES storage_locations(id),
    custody_status VARCHAR(32) NOT NULL DEFAULT 'AWAITING_DEPOSIT',
    is_public_listed BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PRIVATE CLUES, CLAIMS & EVIDENCE
CREATE TABLE private_ownership_clues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    clue_label VARCHAR(100) NOT NULL,
    clue_detail TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_ref VARCHAR(32) UNIQUE NOT NULL,
    item_id UUID NOT NULL REFERENCES items(id),
    claimant_id UUID NOT NULL REFERENCES users(id),
    ownership_explanation TEXT NOT NULL,
    private_clues_provided TEXT NOT NULL,
    claim_status VARCHAR(32) NOT NULL DEFAULT 'CLAIM_SUBMITTED',
    reviewed_by_admin_id UUID REFERENCES users(id),
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE evidence_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id UUID NOT NULL REFERENCES users(id),
    entity_type VARCHAR(24) NOT NULL CHECK (entity_type IN ('LOST_REPORT', 'FOUND_REPORT', 'ITEM', 'CLAIM')),
    entity_id UUID NOT NULL,
    storage_key TEXT UNIQUE NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes INT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    visibility VARCHAR(16) NOT NULL CHECK (visibility IN ('PUBLIC_SAFE', 'PRIVATE_ADMIN')),
    scan_status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (scan_status IN ('PENDING', 'CLEAN', 'QUARANTINED')),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. PHYSICAL RECEIPT, CUSTODY HISTORY & COLLECTION RECORDS
CREATE TABLE physical_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID UNIQUE NOT NULL REFERENCES items(id),
    received_by_admin_id UUID NOT NULL REFERENCES users(id),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    initial_storage_location_id INT NOT NULL REFERENCES storage_locations(id),
    depositor_name VARCHAR(120),
    depositor_contact VARCHAR(80),
    internal_notes TEXT
);

CREATE TABLE custody_history (
    id BIGSERIAL PRIMARY KEY,
    item_id UUID NOT NULL REFERENCES items(id),
    event_type VARCHAR(40) NOT NULL,
    from_status VARCHAR(32),
    to_status VARCHAR(32),
    storage_location_id INT REFERENCES storage_locations(id),
    actor_user_id UUID NOT NULL REFERENCES users(id),
    related_claim_id UUID REFERENCES claims(id),
    notes TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE collection_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number VARCHAR(32) UNIQUE NOT NULL,
    item_id UUID UNIQUE NOT NULL REFERENCES items(id),
    claim_id UUID UNIQUE NOT NULL REFERENCES claims(id),
    verified_by_admin_id UUID NOT NULL REFERENCES users(id),
    recipient_user_id UUID NOT NULL REFERENCES users(id),
    recipient_id_checked VARCHAR(64) NOT NULL,
    verification_outcome VARCHAR(20) NOT NULL CHECK (verification_outcome = 'VERIFIED'),
    handed_over_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    receipt_pdf_storage_key TEXT,
    notes TEXT
);

-- 6. MESSAGING, NOTIFICATIONS & ADMIN ACTIVITY LOG
CREATE TABLE private_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES claims(id),
    sender_user_id UUID NOT NULL REFERENCES users(id),
    message_body TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    related_entity_type VARCHAR(32),
    related_entity_id UUID,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE admin_activity_logs (
    id BIGSERIAL PRIMARY KEY,
    admin_user_id UUID NOT NULL REFERENCES users(id),
    action_code VARCHAR(64) NOT NULL,
    target_table VARCHAR(64) NOT NULL,
    target_id VARCHAR(64) NOT NULL,
    before_state JSONB,
    after_state JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- APPEND-ONLY IMMUTABILITY TRIGGERS
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is strictly append-only. UPDATE and DELETE are prohibited.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_custody_history_append_only
BEFORE UPDATE OR DELETE ON custody_history
FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();

CREATE TRIGGER trg_admin_activity_logs_append_only
BEFORE UPDATE OR DELETE ON admin_activity_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();

-- INDEXES
CREATE INDEX idx_items_custody_status ON items(custody_status);
CREATE INDEX idx_claims_item_status ON claims(item_id, claim_status);
CREATE INDEX idx_custody_history_item ON custody_history(item_id, recorded_at);
CREATE INDEX idx_notifications_user_unread ON notifications(user_id, is_read);
CREATE INDEX idx_lost_reports_search ON lost_reports USING GIN (to_tsvector('english', item_name || ' ' || description));
CREATE INDEX idx_items_search ON items USING GIN (to_tsvector('english', item_name || ' ' || public_description));
