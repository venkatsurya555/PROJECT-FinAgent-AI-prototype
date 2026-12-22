from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, require_roles
from app.db.session import get_db
from app.models import Alert, Transaction, User
from app.schemas import AlertOut, DetectionRunRequest
from app.services.detection import run_detection_engine

router = APIRouter(prefix="/api", tags=["Detection & Alerts"])


@router.post("/detection/run")
def trigger_detection(
    payload: DetectionRunRequest = DetectionRunRequest(),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    return run_detection_engine(
        db,
        user=current_user,
        contamination=payload.contamination,
        large_tx_multiplier=payload.large_tx_multiplier,
        rapid_window_minutes=payload.rapid_window_minutes,
        rapid_tx_count=payload.rapid_tx_count,
        split_window_hours=payload.split_window_hours,
        split_min_count=payload.split_min_count,
        recompute=payload.recompute,
    )


@router.get("/alerts", response_model=list[AlertOut])
def list_alerts(
    severity: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Alert)
    if severity and severity != "all":
        q = q.filter(Alert.severity == severity)
    if status and status != "all":
        q = q.filter(Alert.status == status)
    if search:
        s = f"%{search.strip()}%"
        q = q.filter((Alert.alert_code.ilike(s)) | (Alert.transaction_id.ilike(s)) | (Alert.detection_type.ilike(s)))
    alerts = q.order_by(Alert.anomaly_score.desc(), Alert.detected_at.desc()).all()
    return [AlertOut.model_validate(a) for a in alerts]


@router.get("/alerts/{alert_id}")
def get_alert_detail(alert_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    primary_tx = db.query(Transaction).filter(Transaction.transaction_id == alert.transaction_id).first()
    supporting_txs = (
        db.query(Transaction)
        .filter(Transaction.transaction_id.in_(alert.supporting_transaction_ids or []))
        .order_by(Transaction.timestamp.asc())
        .all()
    )
    return {
        "alert": AlertOut.model_validate(alert).model_dump(),
        "primary_transaction": {
            "transaction_id": primary_tx.transaction_id,
            "timestamp": primary_tx.timestamp.isoformat(),
            "sender_account": primary_tx.sender_account,
            "receiver_account": primary_tx.receiver_account,
            "amount": float(primary_tx.amount),
            "currency": primary_tx.currency,
            "channel": primary_tx.channel,
            "category": primary_tx.category,
        } if primary_tx else None,
        "supporting_transactions": [
            {
                "transaction_id": t.transaction_id,
                "timestamp": t.timestamp.isoformat(),
                "sender_account": t.sender_account,
                "receiver_account": t.receiver_account,
                "amount": float(t.amount),
                "currency": t.currency,
                "is_suspicious": t.is_suspicious,
            }
            for t in supporting_txs
        ],
        "linked_investigation_ids": [i.id for i in alert.investigations],
    }
