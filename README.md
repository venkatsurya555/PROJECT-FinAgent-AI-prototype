# FinAgent AI
### Autonomous Multi-Agent Financial Intelligence, Fraud Investigation and Decision Support Platform

> **Detect. Investigate. Explain. Decide.**

100% **static, client-side React + Vite + TypeScript application** ready for instant **zero-config deployment on Vercel** — no backend server, no database, and no environment variables required.

All investigation workflows run directly in the browser over realistic synthetic banking transaction data (persisted in `localStorage`) so reviewers can click, filter, upload CSVs, run anomaly detection, execute the 6-agent investigation pipeline, inspect interactive graphs, ask grounded questions, record human decisions, and download valid PDF investigation reports.

> **Important Safeguard:** Flagged anomalies and risk indicator scores are decision-support signals — **never confirmed fraud**. Human investigators always retain final decision-making authority. All bundled data is fictional synthetic banking data.

---

## Tech Stack

- **React 18 + Vite 6 + TypeScript 5**
- **Tailwind CSS 3** (Warm Ivory `#F3EEE8`, Deep Teal Green `#17645F`, Coral Orange `#FF6845` frosted glassmorphism UI with micro-animations & fixed floating sidebar)
- **Recharts** (interactive analytics visualizations)
- **React Flow (`@xyflow/react`)** (interactive account relationship graph)
- **React Router 7 & Lucide React**
- **Client-Side Static Engine (`src/lib/staticEngine.ts`, `src/lib/api.ts`)** with `localStorage` persistence
- **Zero-Dependency PDF Exporter (`src/lib/pdfExport.ts`)** generating valid multi-page `%PDF-1.4` reports directly in the browser
- **Hosting:** **Vercel** (`vercel.json` at repository root)

---

## Demo Login Accounts (Built-in)

| Role | Email | Password |
|---|---|---|
| **Administrator** | `admin@finagent.ai` | `Admin@123` |
| **Financial Investigator** | `investigator@finagent.ai` | `Investigate@123` |
| **Compliance Reviewer** | `compliance@finagent.ai` | `Compliance@123` |

*(Quick-fill buttons for all three roles are on the Login screen.)*

---

## Deploy to Vercel (Zero Config)

1. Push this repository to GitHub.
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import the repository.
3. Leave all settings at defaults (already defined in [vercel.json](vercel.json)):
   - **Framework Preset:** `Vite`
   - **Root Directory:** `./` *(repository root)*
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. **Environment Variables:** *None required!*
5. Click **Deploy**.

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

Production build:

```bash
npm run build
```

---

## Project Structure

```text
├── public/
│   └── sample_data/          # Downloadable clean & suspicious sample CSVs
├── src/
│   ├── components/           # Fixed floating glass sidebar, header, badges
│   ├── context/              # AuthContext (demo login, register & RBAC)
│   ├── data/                 # Static synthetic dataset (136 transactions, accounts, rules)
│   ├── lib/                  # Static API adapter, detection/graph/6-agent engine, PDF exporter
│   └── pages/                # All 12 interactive screens
├── docs/ARCHITECTURE.md
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

---

## Features Included

- **Dashboard:** Live KPI summary cards, 5 Recharts visualizations, date filters, recent alerts, active cases, agent activity & high-priority accounts.
- **Transaction Intelligence:** In-browser CSV upload with validation, preview, duplicate skipping, sample CSV downloads (`/sample_data/*.csv`), search, filter, sort & pagination.
- **Alerts & Detection:** Configurable thresholds, hybrid anomaly detection (account baseline, statistical outliers, rapid velocity bursts, pass-through, transaction splitting, activity spike, circular flows), and **One-Click Full Demo**.
- **6-Agent Investigation Pipeline:** Detection → Evidence → Relationship → Compliance → Risk Analysis → Report agents with execution logs, evidence provenance (`EVD-*` linked to `TXN-*`), explainable risk scoring (0–100), and downloadable PDF reports.
- **Network Explorer:** Interactive React Flow directed graph with sequential perimeter ring layout, cycle highlighting, shortest-path fund tracing, and graph statistics.
- **Evidence Centre, Compliance Rules, Reports, Ask FinAgent AI & Audit History:** All functional entirely client-side with `localStorage` persistence.
