from collections import defaultdict
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models import (
    Account,
    AgentExecution,
    Alert,
    Investigation,
    InvestigationReport,
    Transaction,
    User,
)

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("")
def get_dashboard(
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    tx_q = db.query(Transaction)
    if start_date:
        try:
            sd = datetime.fromisoformat(start_date.replace("Z", "+00:00"))
            tx_q = tx_q.filter(Transaction.timestamp >= sd)
        except ValueError:
            pass
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date.replace("Z", "+00:00"))
            tx_q = tx_q.filter(Transaction.timestamp <= ed)
        except ValueError:
            pass

    txs = tx_q.order_by(Transaction.timestamp.asc()).all()
    alerts = db.query(Alert).order_by(Alert.detected_at.desc()).all()
    investigations = db.query(Investigation).order_by(Investigation.updated_at.desc()).all()
    accounts = db.query(Account).order_by(Account.risk_score.desc()).all()
    agent_execs = db.query(AgentExecution).order_by(AgentExecution.started_at.desc()).limit(10).all()
    reports = db.query(InvestigationReport).order_by(InvestigationReport.generated_at.desc()).limit(6).all()

    total_tx = len(txs)
    suspicious_tx = sum(1 for t in txs if t.is_suspicious)
    normal_tx = total_tx - suspicious_tx
    active_inv = sum(1 for i in investigations if i.status in ("New", "Investigating", "Awaiting Review", "Escalated"))
    completed_inv = sum(1 for i in investigations if i.status in ("Approved", "Rejected", "Closed"))
    high_priority_alerts = sum(1 for a in alerts if a.severity in ("high", "critical"))
    flagged_accounts = [a for a in accounts if a.is_flagged]

    # Time series: volume & suspicious vs normal per day
    daily: dict[str, dict] = defaultdict(lambda: {"date": "", "volume": 0.0, "normal": 0, "suspicious": 0, "count": 0})
    cat_counts: dict[str, dict] = defaultdict(lambda: {"category": "", "count": 0, "amount": 0.0})
    risk_dist: dict[str, int] = {"normal": 0, "low": 0, "medium": 0, "high": 0, "critical": 0}

    for t in txs:
        dkey = t.timestamp.strftime("%Y-%m-%d")
        daily[dkey]["date"] = dkey
        daily[dkey]["volume"] = round(daily[dkey]["volume"] + float(t.amount), 2)
        daily[dkey]["count"] += 1
        if t.is_suspicious:
            daily[dkey]["suspicious"] += 1
        else:
            daily[dkey]["normal"] += 1

        ckey = t.category or "general"
        cat_counts[ckey]["category"] = ckey.replace("_", " ").title()
        cat_counts[ckey]["count"] += 1
        cat_counts[ckey]["amount"] = round(cat_counts[ckey]["amount"] + float(t.amount), 2)

        rk = t.risk_status if t.risk_status in risk_dist else "normal"
        risk_dist[rk] += 1

    inv_status_counts: dict[str, int] = defaultdict(int)
    for inv in investigations:
        inv_status_counts[inv.status] += 1

    inv_code_map = {inv.id: inv.case_code for inv in investigations}

    return {
        "summary": {
            "total_transactions": total_tx,
            "suspicious_transactions": suspicious_tx,
            "normal_transactions": normal_tx,
            "active_investigations": active_inv,
            "high_priority_alerts": high_priority_alerts,
            "accounts_under_investigation": len(flagged_accounts),
            "completed_investigations": completed_inv,
            "total_volume": round(sum(float(t.amount) for t in txs), 2),
        },
        "charts": {
            "volume_over_time": [daily[k] for k in sorted(daily.keys())],
            "suspicious_vs_normal": [
                {"name": "Normal", "value": normal_tx},
                {"name": "Suspicious", "value": suspicious_tx},
            ],
            "risk_distribution": [
                {"level": k.title(), "count": v}
                for k, v in risk_dist.items()
            ],
            "categories": sorted(cat_counts.values(), key=lambda x: x["count"], reverse=True)[:8],
            "investigation_statuses": [
                {"status": k, "count": v}
                for k, v in inv_status_counts.items()
            ],
        },
        "recent_alerts": [
            {
                "id": a.id,
                "alert_code": a.alert_code,
                "transaction_id": a.transaction_id,
                "detection_type": a.detection_type,
                "severity": a.severity,
                "anomaly_score": a.anomaly_score,
                "status": a.status,
                "detected_at": a.detected_at.isoformat(),
            }
            for a in alerts[:6]
        ],
        "active_investigations": [
            {
                "id": i.id,
                "case_code": i.case_code,
                "title": i.title,
                "status": i.status,
                "priority": i.priority,
                "risk_score": i.risk_score,
                "risk_category": i.risk_category,
                "updated_at": i.updated_at.isoformat(),
            }
            for i in investigations[:6]
        ],
        "latest_agent_activities": [
            {
                "id": e.id,
                "investigation_id": e.investigation_id,
                "case_code": inv_code_map.get(e.investigation_id, f"CASE-{e.investigation_id}"),
                "agent_name": e.agent_name,
                "status": e.status,
                "duration_ms": e.duration_ms,
                "mode": e.mode,
                "started_at": e.started_at.isoformat() if e.started_at else None,
            }
            for e in agent_execs
        ],
        "high_priority_accounts": [
            {
                "account_number": a.account_number,
                "holder_name": a.holder_name,
                "risk_tier": a.risk_tier,
                "risk_score": a.risk_score,
                "total_incoming": a.total_incoming,
                "total_outgoing": a.total_outgoing,
                "tx_count": a.tx_count,
            }
            for a in accounts[:6]
        ],
        "recent_reports": [
            {
                "id": r.id,
                "report_code": r.report_code,
                "investigation_id": r.investigation_id,
                "case_code": inv_code_map.get(r.investigation_id, ""),
                "title": r.title,
                "version": r.version,
                "generated_at": r.generated_at.isoformat(),
            }
            for r in reports
        ],
    }
