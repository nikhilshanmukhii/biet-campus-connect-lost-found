# BIET Campus Connect — Lost & Found Module v1.0 (Antigravity Rules)

## Autonomous Execution Directive
- When executing `AUTONOMOUS_BUILD_PLAN.md`, work through Phases 1 to 6 sequentially without stopping to ask for user approval between phases.
- After each phase, run `tsc --noEmit`, build, and automated tests. Fix any errors before proceeding to the next phase.
- Never claim a feature works unless it has been built and verified.

## Non-Negotiable Architecture
1. **Single App, Two Interfaces:** One React + TypeScript + Vite + Tailwind app, one auth system, one PostgreSQL/Supabase backend, and two role-specific layouts (`StudentStaffLayout` vs `AdminLayout`).
2. **Automatic Login Routing:** Route users strictly by server-verified `role_code`:
   - `STUDENT`, `TEACHING_STAFF`, `NON_TEACHING_STAFF` -> `/dashboard`
   - `ADMIN`, `SYSTEM_OWNER` -> `/admin/dashboard`
   - NEVER build a manual role selector or dashboard switcher.
3. **Server-Side Security:** Enforce all RBAC via backend API / PostgreSQL Row Level Security (RLS) and explicit table grants—never rely on hiding frontend buttons.
4. **Zero `localStorage` Truth:** Never store reports, claims, inventory, or evidence in `localStorage`.

## Three Independent Lifecycles (Never Merge)
- `report_status`: `OPEN`, `FLAGGED`, `MATCHED_LINKED`, `WITHDRAWN`, `CLOSED`, `ARCHIVED`
- `custody_status`: `AWAITING_DEPOSIT`, `RECEIVED_BY_ADMIN`, `READY_FOR_COLLECTION`, `RETURNED`, `UNCLAIMED_ESCALATED`, `CANCELLED_NOT_DEPOSITED`, `ARCHIVED`
- `claim_status`: `CLAIM_SUBMITTED`, `UNDER_REVIEW`, `INFO_REQUESTED`, `VERIFICATION_PENDING`, `VERIFIED_READY`, `COMPLETED_RETURNED`, `REJECTED`, `WITHDRAWN`

## Hard Operational Invariants
- Online found reports ALWAYS start as `custody_status = 'AWAITING_DEPOSIT'`.
- Online claim approval NEVER sets `custody_status = 'RETURNED'`. Only in-person verification + physical handover (`collection_records`) can mark an item `RETURNED`.
- `private_ownership_clues`, `evidence_files` (private), and reporter phone/email MUST NEVER be returned in public browse/search DTOs.
- `custody_history` and `admin_activity_logs` are strictly **append-only** (no `UPDATE` or `DELETE`).
- Duplicate detection only warns and links—never auto-merges or deletes reports.
- Unclaimed-item reminders only flag/escalate—never auto-dispose items.
- Keep categories, campus locations, storage locations, and reminder thresholds database-driven (never hardcoded).

## Coding Standards
- Validate all API/form inputs with Zod.
- Keep responsive mobile (360px+) and desktop (1440px) accessibility (WCAG 2.1 AA contrast, keyboard navigation).
