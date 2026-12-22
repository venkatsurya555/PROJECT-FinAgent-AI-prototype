from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models import Account, User
from app.services.graph_service import (
    get_account_network,
    get_full_network_overview,
    trace_funds_between_accounts,
)

router = APIRouter(prefix="/api/network", tags=["Network Intelligence"])


@router.get("/overview")
def network_overview(
    min_amount: Optional[float] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_full_network_overview(db, min_amount=min_amount)


@router.get("/accounts")
def list_accounts(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    accounts = db.query(Account).order_by(Account.risk_score.desc(), Account.account_number.asc()).all()
    return [
        {
            "account_number": a.account_number,
            "holder_name": a.holder_name,
            "account_type": a.account_type,
            "institution": a.institution,
            "risk_tier": a.risk_tier,
            "risk_score": a.risk_score,
            "total_incoming": a.total_incoming,
            "total_outgoing": a.total_outgoing,
            "tx_count": a.tx_count,
            "is_flagged": a.is_flagged,
        }
        for a in accounts
    ]


@router.get("/accounts/{account_id}")
def account_network(
    account_id: str,
    depth: int = Query(default=2, ge=1, le=4),
    min_amount: Optional[float] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_account_network(db, account_id.upper(), depth=depth, min_amount=min_amount)


@router.get("/trace")
def trace_funds(
    source: str = Query(..., description="Origin account ID"),
    target: Optional[str] = Query(default=None, description="Optional destination account ID"),
    max_hops: int = Query(default=5, ge=1, le=8),
    min_amount: Optional[float] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return trace_funds_between_accounts(
        db,
        source.strip().upper(),
        target.strip().upper() if target else None,
        max_hops=max_hops,
        min_amount=min_amount,
    )
