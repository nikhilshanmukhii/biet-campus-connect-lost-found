# BIET CAMPUS CONNECT — LOST & FOUND MODULE v1.0
**Complete System Design & Technical Blueprint**
**Version:** 1.0 | **Date:** 1 December 2026

## 1. Executive Summary
Centralized, role-based Lost & Found web application for Bapuji Institute of Engineering and Technology (BIET).
- **Single System, Two Interfaces:** Student & Staff Interface (`/dashboard`, `/browse`, `/report/*`, `/my-activity`, `/notifications`, `/profile`) and Authorised Administrator Interface (`/admin/*`).
- **Physical Custody Separation:** Online found reports start as `AWAITING_DEPOSIT`. Online claim approval never releases an item; physical handover requires in-person verification and generates a downloadable/printable Collection Receipt.

## 2. Mandatory Additional Features (All 9)
1. **Private Ownership Clues:** Admin-curated hidden details excluded from public listings.
2. **Complete Custody History:** Append-only chronological ledger per physical item.
3. **Manual Administrator Item Registration:** Direct walk-in physical intake without an online report (`registration_source = 'ADMIN_MANUAL'`, nullable `found_report_id`).
4. **Duplicate Detection:** Non-destructive `pg_trgm` similarity warnings; never auto-merges or deletes.
5. **Collection Receipt:** Downloadable PDF + printable receipt generated strictly after physical handover.
6. **Unclaimed-Item Reminders:** Configurable thresholds and admin escalation queue; zero automatic disposal.
7. **Image & Document Security:** Max 5MB, allowlisted extensions + magic-byte validation, UUID filenames, private bucket + short-lived signed URLs for claim evidence.
8. **Administrator Activity Log:** Separate append-only audit trail of all sensitive admin actions.
9. **Secure Owner–Administrator Communication:** Claim-linked private message thread with in-app notifications; no public phone numbers.

## 3. Roles & Permissions
- `STUDENT`, `TEACHING_STAFF`, `NON_TEACHING_STAFF` -> Student & Staff Interface. Can report lost/found, browse public-safe listings, submit/track own claims, read own private admin messages, edit/withdraw own eligible pre-receipt reports. Cannot access `/admin/*`, confirm physical receipt/handover, or view others' claims/evidence/private clues.
- `ADMIN` -> Administrator Interface. Can manage reports, confirm physical receipt, register manual items, manage inventory/storage, review claims, verify in-person, confirm physical handover, generate receipts, view custody history & scoped activity logs, manage categories/locations/reminders.
- `SYSTEM_OWNER` -> All Admin permissions + exclusively authorised to grant/revoke Administrator accounts.

## 4. Seven Provisional BIET Decisions (Keep Configurable)
1. Admin Authority: 1 System Owner; multi-admin supported.
2. Authentication: Institutional ID/Email + Password (Argon2id/Supabase Auth); SSO-ready.
3. Locations & Categories: Admin-editable lookup tables.
4. Retention Policy: Configurable reminder days; manual review only, no auto-disposal.
5. Notifications: In-app notification center (pluggable email/SMS later).
6. Public vs. Private Fields: Minimal public card; reporter contact & private clues hidden.
7. Collection Receipts: Downloadable PDF + browser print view.
