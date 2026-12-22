# FinAgent AI — System Architecture

## High-Level Architecture

```mermaid
flowchart LR
  UI["React + Vite + TS + Tailwind\n(Recharts + React Flow)"] -->|REST + JWT| API["FastAPI Backend\n(RBAC + Pydantic)"]
  API --> DB[("PostgreSQL / SQLite\nSQLAlchemy ORM + Alembic")]
  API --> DET["Hybrid Detection Engine\n(Rules + IQR/Z-Score + IsolationForest)"]
  API --> GRAPH["NetworkX Graph Engine\n(Centrality, Shortest Path, Cycles)"]
  API --> LG["LangGraph StateGraph\n6 Specialized Agents"]
  LG --> A1["1. Detection Agent"]
  A1 --> A2["2. Evidence Agent"]
  A2 --> A3["3. Relationship Agent"]
  A3 --> A4["4. Compliance Agent"]
  A4 --> A5["5. Risk Analysis Agent"]
  A5 --> A6["6. Report Agent"]
  A6 --> PDF["ReportLab PDF Exporter"]
  LG -. optional .-> LLM["Configurable LLM Provider\n(Graceful Rule-Based Fallback)"]
```

## Key Design Decisions

1. **Zero-Hallucination Evidence Model:** Every `Evidence` record (`EVD-*`) explicitly stores `source_transaction_ids`, `source_reference`, `verification_status` (`verified_record` vs `analytical_derived`), and `is_ai_generated=False`.
2. **Non-Accusatory Terminology:** Alerts, risk scores, and reports explicitly distinguish *suspicious statistical/pattern anomalies* from *confirmed fraud*. Risk scores (0–100) are documented heuristic indicators rather than calibrated criminal probabilities.
3. **Configurable Demo Compliance Rules:** Every default rule (`DEMO-RULE-001` through `DEMO-RULE-006`) carries `is_demo_rule=True` and explicitly documents that it is NOT a statutory or regulatory mandate.
4. **LLM-Optional Resilience:** `LLMProviderInterface` returns `None` cleanly when unconfigured or unreachable, so all six LangGraph agents execute complete Python/Pandas/Scikit-learn/NetworkX workflows deterministically.
5. **Append-Only Auditability:** All critical actions (auth, CSV upload, detection, investigation start, agent completion, report generation, human decision) append immutable `AuditLog` entries.
6. **Database Portability:** Uses SQLAlchemy 2.0 ORM supporting PostgreSQL in Docker/production and SQLite locally for zero-friction evaluation.
