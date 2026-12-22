from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models import AuditLog, User
from app.schemas import AskFinAgentRequest
from app.services.assistant import answer_investigation_question

router = APIRouter(prefix="/api", tags=["Assistant & Audit"])


@router.post("/assistant/ask")
def ask_finagent(
    payload: AskFinAgentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return answer_investigation_question(
        db,
        question=payload.question,
        investigation_id=payload.investigation_id,
        account_id=payload.account_id,
        transaction_id=payload.transaction_id,
    )


@router.get("/audit")
def list_audit_logs(
    event_type: Optional[str] = Query(default=None),
    investigation_id: Optional[int] = Query(default=None),
    limit: int = Query(default=100, ge=10, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(AuditLog)
    if event_type and event_type != "all":
        q = q.filter(AuditLog.event_type == event_type)
    if investigation_id:
        q = q.filter(AuditLog.investigation_id == investigation_id)
    rows = q.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "event_code": r.event_code,
            "actor_email": r.actor_email,
            "actor_type": r.actor_type,
            "event_type": r.event_type,
            "investigation_id": r.investigation_id,
            "resource_type": r.resource_type,
            "resource_id": r.resource_id,
            "details": r.details,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
