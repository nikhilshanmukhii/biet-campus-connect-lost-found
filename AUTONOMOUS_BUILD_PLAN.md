# AUTONOMOUS BUILD PLAN — PHASES 1 TO 6
Execute each phase in order. Complete all tasks and verification checks before advancing.

## Phase 1 — Foundation, Database Schema, Auth & Two-Interface Routing
1. Scaffold React + TypeScript + Vite + Tailwind CSS frontend (`apps/web`) and backend/Supabase layer (`apps/api` or Supabase client + RLS).
2. Apply `db/migrations/001_initial_schema.sql` including append-only triggers and RLS policies.
3. Seed starter BIET categories, campus locations, storage locations, reminder configs, and 4 test users (Student, Teaching Staff, Admin, System Owner).
4. Build `/login` (no role selector) with automatic server-verified redirection to `/dashboard` (`StudentStaffLayout`) or `/admin/dashboard` (`AdminLayout`).
5. Enforce route guards on frontend AND `403 Forbidden` on backend `/api/v1/admin/*` endpoints.
**Gate 1:** Typecheck passes; Student login -> `/dashboard`; Admin login -> `/admin/dashboard`; Student hitting `/admin/dashboard` or `/api/v1/admin/*` is blocked.

## Phase 2 — Student & Staff Reporting, Browse & Duplicate Detection
1. Build `/dashboard` (welcome, Quick Actions, Recent Lost/Found, My Active Reports, My Pending Claims, unread notifications).
2. Build `/report/lost` & `/report/found` with Zod validation and unique refs (`LST-YYYY-NNNNN`, `FND-YYYY-NNNNN`). Found reports create `items` with `custody_status = 'AWAITING_DEPOSIT'` and show a prominent BIET Admin Office deposit banner.
3. Implement non-blocking duplicate detection (`pg_trgm` / similarity check on name, category, location, date).
4. Build `/browse` with search, filters (category, location, date, status), sort (newest, relevance), and strict public-safe DTOs (no private clues or reporter PII).
5. Implement upload validation (max 5MB, `.jpg/.png/.webp`, magic-byte check, UUID naming).
**Gate 2:** Typecheck passes; Found report stays `AWAITING_DEPOSIT`; public browse response contains zero private clues or PII.

## Phase 3 — Admin Dashboard, Physical Receipt & Manual Registration
1. Build `/admin/dashboard` with all 9 KPI cards + Recent Activity feed.
2. Build `/admin/found-reports` with `AWAITING_DEPOSIT` queue and *Confirm Physical Receipt* modal (timestamp, `physical_item_id`, storage location, internal notes, private ownership clues). Sets `custody_status = 'RECEIVED_BY_ADMIN'`.
3. Build `/admin/inventory` (search, storage move modal, chronological `custody_history` drawer).
4. Build `/admin/inventory/new` for Manual Admin Item Registration (`ADMIN_MANUAL`, nullable `found_report_id`, optional later linking).
5. Ensure all actions append to `custody_history` and `admin_activity_logs`.
**Gate 3:** Typecheck passes; manual registration works without an online report; receipt & storage moves appear in `custody_history`.

## Phase 4 — Claims, Private Clues, Evidence & Secure Messaging
1. Add *Submit Ownership Claim* on `/items/:id` (explanation, private clues, private evidence upload -> `CLM-YYYY-NNNNN`).
2. Build `/admin/claims` split view comparing admin `private_ownership_clues` vs. claimant clues & private evidence (short-lived signed URLs).
3. Implement admin claim actions: *Request Info*, *Approve for In-Person Verification* (`VERIFICATION_PENDING` / `READY_FOR_COLLECTION`—never `RETURNED`), *Reject* (mandatory reason).
4. Build claim-linked `private_messages` thread in `/my-activity` and `/admin/claims` with in-app `notifications`.
**Gate 4:** Typecheck passes; online claim approval does NOT mark item `RETURNED`; other students cannot read claimant evidence or messages.

## Phase 5 — In-Person Verification, Handover & PDF Collection Receipts
1. Build `/admin/returns` (lookup by `claim_ref` or `physical_item_id`, in-person ID & ownership checklist, *Confirm Physical Handover*).
2. Handover atomically inserts `collection_records` (`VERIFIED`, `handed_over_at`), sets `items.custody_status = 'RETURNED'` and `claims.claim_status = 'COMPLETED_RETURNED'`, and appends to `custody_history` and `admin_activity_logs`.
3. Generate downloadable PDF and print-ready Collection Receipt (`RCPT-YYYY-NNNNN`).
4. Lock admin-confirmed receipt and return records as read-only in `/my-activity`.
**Gate 5:** Typecheck passes; PDF receipt downloads/prints cleanly; item only becomes `RETURNED` after handover.

## Phase 6 — User Management, Reminders, Audit Logs & Hardening
1. Build `/admin/users` (search by name/institutional ID, activate/deactivate, System Owner-only *Authorise/Revoke Admin*).
2. Build `/admin/reports` & `/admin/settings` (read-only `admin_activity_logs`, CSV/PDF exports, CRUD for categories, campus locations, storage locations, reminder configs).
3. Implement Unclaimed-Item Reminder job/escalation queue (never auto-disposes).
4. Write and run automated tests for: RBAC `403` checks, append-only DB triggers, upload validation, and Workflows A–F.
**Gate 6:** Full build + all automated tests pass. Report summary of implemented and verified features.
