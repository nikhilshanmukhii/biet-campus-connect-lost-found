# BIET Campus Connect — Lost & Found Module v1.0
## Antigravity IDE Autonomous Starter Pack

### How to Run Everything in One Go
1. **Unzip** this folder and open it in **Google Antigravity IDE** (or Antigravity CLI `agy`).
2. **Enable Autonomous Execution (No Permission Prompts):**
   - In **Antigravity IDE / App**: Press `Shift + Tab` in the prompt box until the mode indicator shows **`auto`** (or open **Settings → Permissions** and enable Auto mode / Allow routine workspace commands).
   - In **Antigravity CLI (`agy`)**: Run `agy --mode=auto` (or `agy --dangerously-skip-permissions` for unconditional auto-approve inside your sandbox).
3. **Paste this single kickoff prompt into Antigravity:**
   > Read `GEMINI.md`, `ARCHITECTURE.md`, `db/migrations/001_initial_schema.sql`, and `AUTONOMOUS_BUILD_PLAN.md`. Execute Phases 1 through 6 sequentially from start to finish without pausing to ask for my confirmation between phases. After each phase, run typecheck, build, and tests, fix any errors automatically, and immediately proceed to the next phase until all 6 phases are complete and verified.

### Included Files
- `GEMINI.md` — Persistent workspace rules auto-loaded by Antigravity on every turn.
- `ARCHITECTURE.md` — Complete 13-section technical blueprint & design specification.
- `AUTONOMOUS_BUILD_PLAN.md` — Step-by-step Phases 1–6 execution plan with verification gates.
- `db/migrations/001_initial_schema.sql` — Production PostgreSQL schema, indexes, and append-only triggers.
