# PrepDeck — Placement Prep Tracker with Spaced Revision + AI (Nebius)

A single-user, local-first placement preparation cockpit built for engineering students preparing for campus placements (SDE / Intern / Analyst roles). Tracks **DSA (Striver's A2Z Sheet)**, **SQL (Striver's SQL Sheet)**, **CS Fundamentals (DBMS, OOPS, OS, CN)**, and **Aptitude (Quantitative, Logical Reasoning, Verbal Ability)** with a **3 / 7 / 30 spaced revision engine**, **AI doubt solver (PrepPilot)**, and **Planly-style AI study planner**.

---

## Quick Start

```bash
# 1. Start MongoDB 7 locally via Docker Compose
docker compose up -d

# 2. Configure server environment (add your NEBIUS_API_KEY if you want AI features)
cp server/.env.example server/.env

# 3. Install all workspace dependencies
npm install

# 4. Seed all 9 tracks, 63 topics, and 754 items (idempotent — safe to re-run)
npm run seed

# 5. Run API server (:5050) + Vite client (:5173, proxied)
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Tech Stack

- **Frontend (`client/`):** React 18, Vite 6, TypeScript, Tailwind CSS v4, React Router v6, Recharts, `lucide-react`, `date-fns`, `react-markdown` + `rehype-highlight` (code copy button).
- **Backend (`server/`):** Node 20, Express 4, TypeScript (`tsx watch`), Mongoose 8, Zod, OpenAI SDK (pointed at Nebius AI Studio).
- **Database:** MongoDB 7 via `docker-compose.yml` (named volume `prepdeck-mongo-data` for persistence across restarts).

---

## The 3 / 7 / 30 Spaced Revision Method

Spaced repetition beats cramming: reviewing just as you're about to forget moves knowledge to long-term memory. The **3 / 7 / 30 ladder** is tuned for placement prep:

- **Solve (`stage 0 → 1`, R1):** Scheduled for `today + 3 days` — catches "solved once but didn't internalize" (most problems fail here).
- **Review 1 remembered (`stage 1 → 2`, R2):** Scheduled for `today + 7 days` — consolidates the pattern.
- **Review 2 remembered (`stage 2 → 3`, R3):** Scheduled for `today + 30 days` — mirrors the real gap between learning a topic and seeing it in an interview.
- **Review 3 remembered (`stage 3 → 4`, Mastered ✓):** Graduates out of the queue forever (`nextReviewAt = null`).
- **Forgot (any of R1–R3):** Restarts at `stage 1` (`today + 3 days`), giving weak problems the repetition they need.
- **Snooze:** Pushes `nextReviewAt` to `today + 1 day` without counting as a review.
- **Overdue handling:** Overdue reviews always reschedule **from today**, never from their past due date. All dates are stored as timezone-safe `'YYYY-MM-DD'` strings (default `Asia/Kolkata`).

---

## Nebius AI Studio Setup (Optional)

AI features (**PrepPilot** chat + **AI Study Planner** polish) use the OpenAI-compatible Nebius AI Studio API **strictly server-side** — the key is never exposed to the client or committed to git.

1. Get an API key from [studio.nebius.ai](https://auth.studio.nebius.ai).
2. Add it to `server/.env`:
   ```ini
   NEBIUS_API_KEY=your_key_here
   NEBIUS_BASE_URL=https://api.studio.nebius.ai/v1
   NEBIUS_MODEL=Qwen/Qwen3-235B-A22B
   ```
   *(If the primary endpoint returns 404, try the fallback `https://api.studio.nebius.com/v1`.)*
3. Restart `npm run dev` and click **Test connection** on the **Settings** page (`/settings`).

**Without an API key:** Everything non-AI works normally — `/ask` displays an informative banner and `/planner` falls back cleanly to the deterministic budget scheduler.

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts Express API server and Vite React client concurrently |
| `npm run seed` | Idempotently seeds all 9 tracks, 63 topics, 754 items, and Settings |
| `npm run test` | Runs Vitest unit + integration tests (date helpers, 3/7/30 engine, API) |
| `npm run typecheck` | Type-checks both `server` and `client` |
| `npm run build` | Builds `server` and production `client/dist` bundle |

---

## Seeded Tracks Summary

| Track | Key | Topics | Items | Model |
|---|---|---:|---:|---|
| DSA — Striver's A2Z Sheet | `dsa-a2z` | 19 | 412 | Problems (3/7/30) |
| SQL — Striver's SQL Sheet | `sql-50` | 7 | 91 | Problems (3/7/30) |
| DBMS Interview Prep | `dbms` | 10 | 51 | Theory Qs (3/7/30) |
| OOPS Interview Prep | `oops` | 8 | 51 | Theory Qs (3/7/30) |
| Operating Systems Interview Prep | `os` | 8 | 52 | Theory Qs (3/7/30) |
| Computer Networks Interview Prep | `cn` | 8 | 50 | Theory Qs (3/7/30) |
| Aptitude — Quantitative | `apt-quant` | 1 | 25 | Practice-count + 3/7/30 |
| Aptitude — Logical Reasoning | `apt-logical` | 1 | 14 | Practice-count + 3/7/30 |
| Aptitude — Verbal Ability | `apt-verbal` | 1 | 8 | Practice-count + 3/7/30 |

---

## Backup, Restore & Reset

- Open **Settings → Backup & Restore** to export all MongoDB collections as a single `prepdeck-backup.json` file or restore from one.
- **Danger Zone → Reset all progress** requires a two-step confirmation and lets you keep custom items you added.

---

## Decisions

1. **Default API port `5050` instead of `5000`:** On macOS, ControlCenter (AirPlay Receiver) binds port `5000` by default. Using `PORT=5050` (with Vite proxying `/api → http://localhost:5050`, overrideable via `API_PROXY_TARGET`) prevents port-collision startup failures out of the box.
2. **Idempotent seed matching on `(trackKey, title)`:** Re-running `npm run seed` upserts tracks/topics and uses `$setOnInsert` for items so existing progress, notes, and schedules are never touched.
3. **Seeded `url: null` honesty rule:** Rather than fabricating unverified problem URLs, seeded items ship with `url: null`; users can attach links via the edit modal or bulk import (`Title | URL | Easy|Medium|Hard | Topic`).
4. **Long-horizon Planner LLM polish:** For plans ≤ 28 days, the full day-by-day candidate plan is polished and Zod-validated with one repair retry and automatic deterministic fallback. For plans > 28 days (up to the 12-week cap), the deterministic schedule handles all daily tasks and the LLM polishes the weekly focus summaries to stay comfortably within model output token limits.
5. **Tailwind CSS v4 theme tokens:** Dark theme is the default; toggling to light mode adds `.light` on `<html>` and persists via `/api/settings`.
