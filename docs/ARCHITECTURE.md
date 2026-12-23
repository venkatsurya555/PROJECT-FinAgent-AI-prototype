# FinAgent AI — Static Vercel Architecture

FinAgent AI is structured as a **single static SPA** hosted directly on **Vercel** with zero backend infrastructure or environment variables.

```mermaid
flowchart LR
  UI["React 18 + Vite 6 + TS + Tailwind\n(12 Interactive Screens)"] --> API["Static API Adapter\n(src/lib/api.ts)"]
  API --> ENG["Client-Side Engine\n(src/lib/staticEngine.ts)"]
  ENG --> DATA["Static Synthetic Dataset\n(src/data/staticTransactions.json\n& staticDataset.ts)"]
  ENG --> LS[("Browser localStorage\n(Persists Uploads, Cases,\nDecisions & Audit Log)")]
  ENG --> PDF["Pure TS PDF 1.4 Exporter\n(src/lib/pdfExport.ts)"]
  UI --> CSV["Static Sample CSVs\n(public/sample_data/*.csv)"]
```

## Key Architectural Guarantees

1. **Zero Backend Dependencies:** All REST routes used by the UI (`/api/auth/*`, `/api/dashboard`, `/api/transactions/*`, `/api/detection/run`, `/api/alerts`, `/api/investigations/*`, `/api/agents/status`, `/api/network/*`, `/api/evidence`, `/api/compliance/*`, `/api/reports`, `/api/assistant/ask`, `/api/audit`) resolve locally via `src/lib/api.ts`.
2. **Real In-Browser Computation:** Detection patterns, directed graph cycle discovery, fund tracing, CSV validation, compliance rule evaluation, and 6-agent investigation outputs are computed dynamically from the actual active transaction list.
3. **Resettable State:** Clearing `localStorage` key `finagent_static_store_v1` restores the clean initial static snapshot (`136` transactions, seeded alerts, and `CASE-DEMO01`).
4. **Zero-Config Vercel Deployment:** Root `vercel.json` defines Vite build settings and SPA fallback rewrites so every deep link (`/network`, `/investigations/1`, `/audit`, etc.) works cleanly in production.
