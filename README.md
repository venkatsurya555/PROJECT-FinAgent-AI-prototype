# FinAgent AI
### Autonomous Multi-Agent Financial Intelligence, Fraud Investigation and Decision Support Platform

> **Detect. Investigate. Explain. Decide.**

Built as an **SIH Open Innovation (Agentic AI & FinTech)** prototype.

FinAgent AI demonstrates how six specialized AI agents orchestrated with **LangGraph** collaborate with statistical anomaly detection (**Isolation Forest + Rules + Account Baselines**), **NetworkX** relationship graphs, traceable evidence linking, configurable demonstration compliance rules, and explainable risk scoring to assist human financial crime investigators.

> **Important Safeguard:** Flagged anomalies and risk indicator scores are decision-support signals — **never confirmed fraud**. Human investigators always retain final decision-making authority. All bundled data is fictional synthetic banking data.

---

## Key Capabilities

- **Authentication & RBAC:** JWT auth, bcrypt password hashing, demo registration, role-based permissions (`Administrator`, `Financial Investigator`, `Compliance Reviewer`).
- **Transaction Intelligence:** CSV upload with column/amount/timestamp validation, duplicate detection, preview mode, sample CSV downloads, searchable/filterable/sortable Transaction Explorer.
- **Hybrid Suspicious Detection Engine:** Combines account-level baselines, statistical IQR/z-score outliers, Scikit-learn **Isolation Forest**, rapid velocity bursts, pass-through/fan-out, transaction splitting, activity spikes, and **NetworkX** circular transaction detection.
- **Six-Agent LangGraph Orchestrator:**
  1. **Detection Agent** — Analyzes alerts and explains why anomalies fired.
  2. **Evidence Agent** — Collects traceable database records linked to source `transaction_id`s.
  3. **Relationship Agent** — Runs NetworkX graph analytics, multi-hop tracing, and cycle detection.
  4. **Compliance Agent** — Evaluates configurable demonstration investigation rules (clearly labeled non-statutory).
  5. **Risk Analysis Agent** — Calculates explainable weighted indicator score (0–100), contributing factors, missing & conflicting evidence.
  6. **Report Agent** — Synthesizes structured executive summary, limitations, and recommended next steps.
- **Interactive Financial Network Explorer:** Built with `@xyflow/react` (React Flow) + NetworkX backend. Zoom/pan, cycle highlighting, account details, degree centrality, and shortest-path fund tracing.
- **Evidence Centre:** Every finding maps to traceable `EVD-*` records and real `TXN-*` references.
- **Case Management & Human Review:** Full workflow (`New` → `Investigating` → `Awaiting Review` → `Escalated` / `Approved` / `Rejected` / `Closed`) with review comments and history.
- **Downloadable PDF Reports:** Audit-ready multi-section PDF generated via **ReportLab**.
- **Ask FinAgent AI:** Grounded assistant separating **Retrieved Database Facts** from **Explanatory Commentary**.
- **Append-Only Audit Trail:** Logs logins, CSV uploads, detections, investigations, agents, reports, and human decisions.
- **One-Click Full Demo Workflow:** Loads synthetic data → runs detection → creates alert case → executes all 6 agents → generates PDF report.
- **Graceful LLM Fallback:** Optional configurable LLM interface (`openai`, `ollama`, `custom`) with zero-config deterministic fallback when no LLM key is set.

---

## Demo Accounts (Seeded Automatically)

| Role | Email | Password |
|---|---|---|
| **Administrator** | `admin@finagent.ai` | `Admin@123` |
| **Financial Investigator** | `investigator@finagent.ai` | `Investigate@123` |
| **Compliance Reviewer** | `compliance@finagent.ai` | `Compliance@123` |

---

## Quick Start (Local Development)

### 1. Backend (FastAPI + Python 3.13)

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

- Uses zero-config SQLite locally (`sqlite:///./finagent.db`) or PostgreSQL when `DATABASE_URL` is configured.
- Seeds roles, demo users, 6 configurable demonstration compliance rules, and synthetic transactions with fraud scenarios automatically on first boot.
- Interactive OpenAPI docs: `http://localhost:8000/docs`

### 2. Frontend (React + Vite + TypeScript + Tailwind)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests automatically to `http://localhost:8000`.

### 3. Docker Compose (PostgreSQL + Backend + Frontend)

```bash
cp .env.example .env
docker compose up --build
```

---

## Running Automated Tests

```powershell
cd backend
.\.venv\Scripts\pytest tests\test_finagent.py -v
```

Frontend type-check & production build:

```powershell
cd frontend
npx tsc -b && npx vite build
```

---

## Demo Walkthrough (3-Minute Hackathon Flow)

1. Open `http://localhost:5173` and click **Financial Investigator** quick-fill → **Sign In**.
2. Review the live **Dashboard** KPIs and 5 charts populated from synthetic DB records.
3. Visit **Transactions** → download or upload CSV from `sample_data/suspicious_transactions.csv` to demonstrate validation & duplicate handling.
4. Visit **Alerts & Detection** → click **One-Click Full Demo** (or pick any Circular/Splitting/Rapid alert and click **Investigate with AI**).
5. Inspect all **6 LangGraph Agents**, **logs**, **Evidence**, **Risk Breakdown**, and **Demo Rules** in the Case Workspace.
6. Click **Open Graph** to inspect circular money flow (`ACC-301 → ACC-302 → ACC-303 → ACC-304 → ACC-301`) in React Flow.
7. Click **Download PDF Report** to export the formatted multi-section PDF investigation report.
8. Open **Ask FinAgent AI** and ask: `"Trace the money movement from ACC-301 and which rules triggered?"`
9. Record a human decision under **Human Review** and verify it in **Audit History**.

---

## Deployment

- **Frontend (Vercel):** Set root directory to `frontend`, build command `npm run build`, output directory `dist`, env var `VITE_API_BASE_URL=<backend-url>`. `frontend/vercel.json` handles SPA rewrites.
- **Backend (Render / Railway / Fly.io):** Use `backend/Dockerfile` or `render.yaml`. Provision PostgreSQL and set `DATABASE_URL`, `SECRET_KEY`, and `CORS_ORIGINS`.

---

## Project Structure

```text
PROJECT FinAgent AI/
├── backend/
│   ├── app/
│   │   ├── agents/          # Pydantic schemas + LangGraph 6-agent orchestrator
│   │   ├── api/             # FastAPI routers (auth, dashboard, tx, detection, cases, network, compliance, assistant, demo)
│   │   ├── core/            # Settings, JWT/bcrypt security, RBAC deps
│   │   ├── db/              # SQLAlchemy engine & session
│   │   ├── models/          # 16 relational ORM tables
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   └── services/        # CSV ingestion, detection ML, NetworkX, compliance, LLM wrapper, ReportLab PDF, assistant, audit, seeding
│   ├── alembic/             # Migration config & environment
│   ├── tests/               # Comprehensive pytest suite
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/      # Layout sidebar/header, Badges, Disclaimer banners
│   │   ├── context/         # AuthContext (JWT + RBAC)
│   │   ├── lib/             # Axios API client & formatters
│   │   └── pages/           # 12 complete integrated screens
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── vercel.json
│   └── package.json
├── sample_data/             # Generated suspicious & clean CSV datasets
├── docs/ARCHITECTURE.md
├── docker-compose.yml
├── render.yaml
└── .env.example
```
