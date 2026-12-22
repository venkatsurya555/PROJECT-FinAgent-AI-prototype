from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import assistant, auth, compliance, dashboard, demo, detection, investigations, network, transactions
from app.core.config import get_settings
from app.db.session import Base, SessionLocal, engine
from app.models import Transaction
from app.services.detection import run_detection_engine
from app.services.seed import (
    generate_synthetic_transactions,
    import_transaction_dicts,
    seed_roles_users_rules,
)

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_roles_users_rules(db)
        # Seed realistic synthetic dataset on very first boot so dashboard is immediately demonstrable
        if db.query(Transaction).count() == 0:
            records = generate_synthetic_transactions(seed=42, include_suspicious=True)
            import_transaction_dicts(db, records, source_label="initial_synthetic_seed")
            run_detection_engine(db, recompute=True)
    finally:
        db.close()
    yield


app = FastAPI(
    title="FinAgent AI API",
    description="Autonomous Multi-Agent Financial Intelligence, Fraud Investigation and Decision Support Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(transactions.router)
app.include_router(detection.router)
app.include_router(investigations.router)
app.include_router(network.router)
app.include_router(compliance.router)
app.include_router(assistant.router)
app.include_router(demo.router)


@app.get("/", tags=["Health"])
def root():
    return {
        "name": settings.APP_NAME,
        "tagline": settings.APP_TAGLINE,
        "status": "operational",
        "llm_mode": "llm_assisted" if settings.llm_enabled else "deterministic_fallback",
        "docs_url": "/docs",
    }


@app.get("/api/health", tags=["Health"])
def health():
    return {
        "status": "ok",
        "database": "postgresql" if "postgres" in settings.DATABASE_URL else "sqlite",
        "llm_enabled": settings.llm_enabled,
        "llm_provider": settings.LLM_PROVIDER,
    }
