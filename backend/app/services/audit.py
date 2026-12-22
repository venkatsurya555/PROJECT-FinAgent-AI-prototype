import uuid
from typing import Any, Optional
from sqlalchemy.orm import Session
from app.models import AuditLog


def record_audit_event(
    db: Session,
    *,
    event_type: str,
    actor_email: str = "system@finagent.local",
    actor_id: Optional[int] = None,
    actor_type: str = "user",
    investigation_id: Optional[int] = None,
    resource_type: str = "system",
    resource_id: str = "",
    details: Optional[dict[str, Any]] = None,
    commit: bool = False,
) -> AuditLog:
    """Append-only audit logger. Records are never updated or deleted by app logic."""
    log = AuditLog(
        event_code=f"AUD-{uuid.uuid4().hex[:10].upper()}",
        actor_id=actor_id,
        actor_email=actor_email,
        actor_type=actor_type,
        event_type=event_type,
        investigation_id=investigation_id,
        resource_type=resource_type,
        resource_id=str(resource_id),
        details=details or {},
    )
    db.add(log)
    if commit:
        db.commit()
        db.refresh(log)
    else:
        db.flush()
    return log
