import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Account,
    Alert,
    AuditLog,
    Evidence,
    Investigation,
    InvestigationReport,
    RuleExecutionResult,
    Transaction,
)
from app.services.audit import record_audit_event
from app.services.graph_service import build_transaction_graph, detect_circular_patterns
from app.services.report_pdf import generate_investigation_pdf

settings = get_settings()


def create_investigation_report(
    db: Session,
    investigation: Investigation,
    generated_by_id: Optional[int] = None,
    actor_email: str = "system@finagent.local",
) -> InvestigationReport:
    existing_count = db.query(InvestigationReport).filter(InvestigationReport.investigation_id == investigation.id).count()
    version = existing_count + 1
    report_code = f"RPT-{investigation.case_code.replace('CASE-', '')}-V{version}-{uuid.uuid4().hex[:4].upper()}"

    alert: Optional[Alert] = investigation.alert
    evidence_items = db.query(Evidence).filter(Evidence.investigation_id == investigation.id).order_by(Evidence.collected_at.asc()).all()
    all_tx_refs = set()
    if investigation.primary_transaction_id:
        all_tx_refs.add(investigation.primary_transaction_id)
    for ev in evidence_items:
        all_tx_refs.update(ev.source_transaction_ids or [])

    txs = db.query(Transaction).filter(Transaction.transaction_id.in_(list(all_tx_refs))).order_by(Transaction.timestamp.asc()).all() if all_tx_refs else []
    acct_nos = set(investigation.primary_accounts or [])
    for tx in txs:
        acct_nos.add(tx.sender_account)
        acct_nos.add(tx.receiver_account)
    accts = db.query(Account).filter(Account.account_number.in_(list(acct_nos))).all() if acct_nos else []

    g, _ = build_transaction_graph(db)
    cycles = [c for c in detect_circular_patterns(g, max_len=6) if any(a in acct_nos for a in c)] if acct_nos else []
    sub_g = g.subgraph(acct_nos) if acct_nos else g

    rule_results = db.query(RuleExecutionResult).filter(RuleExecutionResult.investigation_id == investigation.id).all()
    latest_risk = investigation.risk_assessments[-1] if investigation.risk_assessments else None
    audits = db.query(AuditLog).filter(AuditLog.investigation_id == investigation.id).order_by(AuditLog.created_at.desc()).limit(25).all()

    report_payload = {
        "report_code": report_code,
        "version": version,
        "title": f"Investigation Report — {investigation.case_code}: {investigation.title}",
        "identification": {
            "case_code": investigation.case_code,
            "title": investigation.title,
            "status": investigation.status,
            "priority": investigation.priority,
            "primary_transaction_id": investigation.primary_transaction_id,
            "primary_accounts": investigation.primary_accounts or [],
            "risk_score": investigation.risk_score,
            "risk_category": investigation.risk_category,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        },
        "executive_summary": investigation.summary or "Investigation pending completion of multi-agent analysis.",
        "alert_information": {
            "alert_code": alert.alert_code,
            "detection_type": alert.detection_type,
            "severity": alert.severity,
            "anomaly_score": alert.anomaly_score,
            "triggered_indicators": alert.triggered_indicators,
            "explanation": alert.explanation,
        } if alert else None,
        "suspicious_transactions": [
            {
                "transaction_id": t.transaction_id,
                "timestamp": t.timestamp.isoformat(),
                "sender_account": t.sender_account,
                "receiver_account": t.receiver_account,
                "amount": float(t.amount),
                "currency": t.currency,
                "transaction_type": t.transaction_type,
                "channel": t.channel,
                "risk_status": t.risk_status,
                "anomaly_score": float(t.anomaly_score),
            }
            for t in txs[:25]
        ],
        "accounts": [
            {
                "account_number": a.account_number,
                "holder_name": a.holder_name,
                "account_type": a.account_type,
                "institution": a.institution,
                "total_incoming": float(a.total_incoming),
                "total_outgoing": float(a.total_outgoing),
                "tx_count": a.tx_count,
                "risk_tier": a.risk_tier,
                "risk_score": float(a.risk_score),
            }
            for a in accts[:20]
        ],
        "network_analysis": {
            "node_count": sub_g.number_of_nodes(),
            "edge_count": sub_g.number_of_edges(),
            "cycles": cycles[:6],
        },
        "agent_findings": [
            {
                "agent_name": f.agent_name,
                "title": f.title,
                "summary": f.summary,
                "confidence_note": f.confidence_note,
                "source_transaction_ids": f.source_transaction_ids,
            }
            for f in investigation.agent_findings
        ],
        "evidence": [
            {
                "evidence_code": e.evidence_code,
                "evidence_type": e.evidence_type,
                "title": e.title,
                "description": e.description,
                "source_reference": e.source_reference,
                "verification_status": e.verification_status,
                "source_transaction_ids": e.source_transaction_ids,
                "collected_at": e.collected_at.isoformat(),
            }
            for e in evidence_items
        ],
        "compliance_results": [
            {
                "rule_code": r.rule_code,
                "rule_name": r.rule_code,
                "triggered": r.triggered,
                "explanation": r.explanation,
                "transaction_ids": r.transaction_ids,
            }
            for r in rule_results
        ],
        "risk_assessment": {
            "risk_score": latest_risk.risk_score,
            "priority_category": latest_risk.priority_category,
            "contributing_factors": latest_risk.contributing_factors,
            "missing_evidence": latest_risk.missing_evidence,
            "conflicting_evidence": latest_risk.conflicting_evidence,
            "explanation": latest_risk.explanation,
            "scoring_methodology": latest_risk.scoring_methodology,
        } if latest_risk else None,
        "limitations": [
            "Generated from synthetic banking data; no external live banking or KYC feeds connected.",
            "Risk scores are heuristic prioritization indicators, NOT probabilities of criminal activity.",
            "Compliance rule matches reflect configurable demonstration rules, not statutory rulings.",
            *(latest_risk.missing_evidence if latest_risk else []),
        ],
        "recommended_next_steps": [
            "Verify source transaction records and counterparty documentation.",
            "Review connected account relationships and circular flow paths.",
            "Record final decision by an authorized Financial Investigator or Compliance Reviewer.",
        ],
        "human_decisions": [
            {
                "decision": d.decision,
                "comments": d.comments,
                "previous_status": d.previous_status,
                "new_status": d.new_status,
                "decided_at": d.decided_at.isoformat(),
            }
            for d in investigation.decisions
        ],
        "audit_trail": [
            {
                "event_code": a.event_code,
                "event_type": a.event_type,
                "actor_email": a.actor_email,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits
        ],
    }

    pdf_filename = f"{report_code}.pdf"
    pdf_path = os.path.join(settings.REPORTS_DIR, pdf_filename)
    generate_investigation_pdf(report_payload, pdf_path)

    report = InvestigationReport(
        report_code=report_code,
        investigation_id=investigation.id,
        version=version,
        title=report_payload["title"],
        report_json=report_payload,
        pdf_path=pdf_path,
        generated_by_id=generated_by_id,
    )
    db.add(report)
    db.commit()
    db.refresh(report)

    record_audit_event(
        db,
        event_type="report_generated",
        actor_id=generated_by_id,
        actor_email=actor_email,
        investigation_id=investigation.id,
        resource_type="investigation_report",
        resource_id=report_code,
        details={"version": version, "pdf_filename": pdf_filename},
        commit=True,
    )
    return report
