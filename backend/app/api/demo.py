import uuid
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.orchestrator import run_multi_agent_investigation
from app.core.deps import require_roles
from app.db.session import get_db
from app.models import Alert, Investigation, User
from app.services.detection import run_detection_engine
from app.services.seed import generate_synthetic_transactions, import_transaction_dicts

router = APIRouter(prefix="/api/demo", tags=["Demonstration Workflow"])


@router.post("/load-and-analyze")
def demo_load_and_analyze(
    include_suspicious: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    """Steps 1-3 of the one-click demo workflow: load synthetic data & run detection."""
    records = generate_synthetic_transactions(seed=42, include_suspicious=include_suspicious)
    import_stats = import_transaction_dicts(db, records, source_label="one_click_demo")
    detection = run_detection_engine(db, user=current_user, recompute=True)
    top_alerts = db.query(Alert).order_by(Alert.anomaly_score.desc()).limit(5).all()
    return {
        "import_stats": import_stats,
        "detection": detection,
        "top_alerts": [
            {
                "id": a.id,
                "alert_code": a.alert_code,
                "transaction_id": a.transaction_id,
                "detection_type": a.detection_type,
                "severity": a.severity,
                "anomaly_score": a.anomaly_score,
            }
            for a in top_alerts
        ],
    }


@router.post("/run-full-workflow")
def demo_run_full_workflow(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    """Executes the complete end-to-end demonstration: load -> detect -> create case -> run 6 agents -> generate report."""
    records = generate_synthetic_transactions(seed=42, include_suspicious=True)
    import_stats = import_transaction_dicts(db, records, source_label="full_demo_workflow")
    detection = run_detection_engine(db, user=current_user, recompute=True)

    alert = (
        db.query(Alert)
        .filter(Alert.detection_type.ilike("%Circular%"))
        .order_by(Alert.anomaly_score.desc())
        .first()
    ) or db.query(Alert).order_by(Alert.anomaly_score.desc()).first()

    if not alert:
        raise HTTPException(status_code=500, detail="Detection did not generate any alerts.")

    inv = Investigation(
        case_code=f"CASE-{uuid.uuid4().hex[:6].upper()}",
        title=f"{alert.detection_type} — {alert.transaction_id}",
        description=alert.explanation,
        alert_id=alert.id,
        primary_transaction_id=alert.transaction_id,
        primary_accounts=list(alert.account_ids or []),
        status="New",
        priority=alert.severity,
        assigned_to_id=current_user.id,
        created_by_id=current_user.id,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)

    run_multi_agent_investigation(db, inv, actor_email=current_user.email, actor_id=current_user.id)

    return {
        "import_stats": import_stats,
        "detection": detection,
        "alert_id": alert.id,
        "alert_code": alert.alert_code,
        "investigation_id": inv.id,
        "case_code": inv.case_code,
        "status": inv.status,
        "risk_score": inv.risk_score,
        "risk_category": inv.risk_category,
    }
