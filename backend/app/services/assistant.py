import re
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import Alert, Evidence, Investigation, RuleExecutionResult, Transaction
from app.services.graph_service import get_account_network, trace_funds_between_accounts
from app.services.llm_provider import llm_provider


def answer_investigation_question(
    db: Session,
    *,
    question: str,
    investigation_id: Optional[int] = None,
    account_id: Optional[str] = None,
    transaction_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Grounded investigation Q&A assistant.
    Retrieves actual database facts FIRST and never invents transactions or account links.
    Clearly separates retrieved_facts from explanatory narrative.
    """
    q_lower = question.lower()

    # Auto-extract ACC-xxx or TXN-xxx from question text
    acc_matches = re.findall(r"\bACC-\d+\b", question.upper())
    tx_matches = re.findall(r"\bTXN-\d+\b", question.upper())
    target_acc = account_id or (acc_matches[0] if acc_matches else None)
    target_tx = transaction_id or (tx_matches[0] if tx_matches else None)

    inv: Optional[Investigation] = None
    if investigation_id:
        inv = db.query(Investigation).filter(Investigation.id == investigation_id).first()
    if inv and not target_tx and inv.primary_transaction_id:
        target_tx = inv.primary_transaction_id
    if inv and not target_acc and inv.primary_accounts:
        target_acc = inv.primary_accounts[0]

    facts: list[dict[str, Any]] = []
    sources: list[str] = []
    answer_parts: list[str] = []

    # 1. Why flagged / transaction details
    if target_tx and any(k in q_lower for k in ("why", "flag", "alert", "tx", "transaction", "evidence", "rule")):
        tx = db.query(Transaction).filter(Transaction.transaction_id == target_tx).first()
        alert = db.query(Alert).filter(Alert.transaction_id == target_tx).first()
        if tx:
            facts.append({
                "type": "transaction_record",
                "reference": tx.transaction_id,
                "detail": f"{tx.sender_account} -> {tx.receiver_account}, {tx.currency} {tx.amount:,.2f} on {tx.timestamp.isoformat()[:19]} ({tx.channel})",
            })
            sources.append(tx.transaction_id)
        if alert:
            facts.append({
                "type": "alert_record",
                "reference": alert.alert_code,
                "detail": f"Type: {alert.detection_type} | Severity: {alert.severity} | Score: {alert.anomaly_score:.2f} | Indicators: {', '.join(alert.triggered_indicators)}",
            })
            answer_parts.append(
                f"Transaction {target_tx} was flagged by alert {alert.alert_code} ({alert.detection_type}, severity={alert.severity}, "
                f"anomaly score={alert.anomaly_score:.2f}). Triggered indicators: {', '.join(i.replace('_', ' ') for i in alert.triggered_indicators)}. "
                f"Reminder: flagged activity indicates an anomaly for human review, not confirmed fraud."
            )
        elif tx:
            answer_parts.append(
                f"Transaction {target_tx} ({tx.sender_account} -> {tx.receiver_account}, {tx.currency} {tx.amount:,.2f}) "
                f"currently has risk status '{tx.risk_status}' with anomaly score {tx.anomaly_score:.2f}. No alert record is attached to it."
            )
        else:
            answer_parts.append(f"No transaction record matching '{target_tx}' was found in the database.")

    # 2. Trace money movement / connected accounts
    if target_acc and any(k in q_lower for k in ("connect", "trace", "money", "flow", "network", "path", "account", "cycle", "loop")):
        net = get_account_network(db, target_acc, depth=2)
        if net["found"]:
            connected = [n["id"] for n in net["nodes"] if n["id"] != target_acc]
            trace = trace_funds_between_accounts(db, target_acc, max_hops=3)
            facts.append({
                "type": "network_stats",
                "reference": f"graph:{target_acc}",
                "detail": (
                    f"{len(connected)} connected account(s): {', '.join(connected[:12])}. "
                    f"In-degree={net['stats']['in_degree']}, Out-degree={net['stats']['out_degree']}, "
                    f"Incoming=INR {net['stats']['total_incoming']:,.2f}, Outgoing=INR {net['stats']['total_outgoing']:,.2f}, "
                    f"Cycles={len(net['stats']['cycles_involving_account'])}."
                ),
            })
            for p in trace.get("paths", [])[:5]:
                facts.append({
                    "type": "transfer_path",
                    "reference": " -> ".join(p["nodes"]),
                    "detail": f"{p['hop_count']} hop(s), cumulative edge volume INR {p['cumulative_edge_amount']:,.2f}",
                })
                sources.extend(tid for leg in p["legs"] for tid in leg["tx_ids"])
            answer_parts.append(
                f"From actual transaction records, {target_acc} connects to {len(connected)} account(s) "
                f"({', '.join(connected[:8])}{'...' if len(connected) > 8 else ''}). "
                f"Total incoming: INR {net['stats']['total_incoming']:,.2f}; outgoing: INR {net['stats']['total_outgoing']:,.2f}. "
                + (
                    f"Circular transfer pattern(s) detected: {'; '.join(' -> '.join(c + [c[0]]) for c in net['stats']['cycles_involving_account'][:3])}."
                    if net["stats"]["cycles_involving_account"]
                    else "No circular transfer cycles involve this account."
                )
            )
        else:
            answer_parts.append(f"Account '{target_acc}' has no recorded transactions in the database.")

    # 3. Evidence, rules, report, missing information for an investigation
    if inv:
        if any(k in q_lower for k in ("evidence", "support", "proof")):
            ev_items = db.query(Evidence).filter(Evidence.investigation_id == inv.id).all()
            for e in ev_items[:8]:
                facts.append({
                    "type": "evidence_item",
                    "reference": e.evidence_code,
                    "detail": f"[{e.verification_status}] {e.title} (txs: {', '.join((e.source_transaction_ids or [])[:4])})",
                })
                sources.extend(e.source_transaction_ids or [])
            answer_parts.append(f"Case {inv.case_code} has {len(ev_items)} linked evidence item(s) derived from database records.")

        if any(k in q_lower for k in ("rule", "compliance", "trigger")):
            rules = db.query(RuleExecutionResult).filter(RuleExecutionResult.investigation_id == inv.id).all()
            trig = [r for r in rules if r.triggered]
            for r in trig:
                facts.append({
                    "type": "demo_rule_match",
                    "reference": r.rule_code,
                    "detail": r.explanation,
                })
                sources.extend(r.transaction_ids or [])
            answer_parts.append(
                f"{len(trig)} of {len(rules)} configurable demonstration rule(s) triggered on {inv.case_code}: "
                f"{', '.join(r.rule_code for r in trig) or 'None'}. Note: these are demonstration rules, not statutory rulings."
            )

        if any(k in q_lower for k in ("missing", "gap", "uncertain", "limit")):
            latest_risk = inv.risk_assessments[-1] if inv.risk_assessments else None
            missing = latest_risk.missing_evidence if latest_risk else [
                "KYC/beneficial ownership documentation",
                "Commercial invoices / purpose of payment confirmation",
                "External counterparty bank statement verification",
            ]
            for m in missing:
                facts.append({"type": "missing_evidence", "reference": inv.case_code, "detail": m})
            answer_parts.append("Information still missing before final adjudication: " + "; ".join(missing))

        if any(k in q_lower for k in ("report", "summary", "explain")) and not answer_parts:
            answer_parts.append(inv.summary or f"Case {inv.case_code} is in status '{inv.status}' (risk={inv.risk_score}). Run the multi-agent workflow to generate findings.")
            facts.append({"type": "investigation_summary", "reference": inv.case_code, "detail": f"Status={inv.status}, Priority={inv.priority}, Risk={inv.risk_score}/100"})

    # 4. General platform overview fallback
    if not answer_parts:
        tx_count = db.query(Transaction).count()
        alert_count = db.query(Alert).count()
        inv_count = db.query(Investigation).count()
        top_alerts = db.query(Alert).order_by(Alert.anomaly_score.desc()).limit(3).all()
        for a in top_alerts:
            facts.append({
                "type": "top_alert",
                "reference": a.alert_code,
                "detail": f"{a.transaction_id}: {a.detection_type} (score={a.anomaly_score:.2f}, severity={a.severity})",
            })
            sources.append(a.transaction_id)
        answer_parts.append(
            f"Currently the database contains {tx_count} transactions, {alert_count} suspicious alerts, and {inv_count} investigation cases. "
            "Try asking about a specific transaction (e.g., 'Why was TXN-10120 flagged?'), account (e.g., 'Trace money movement from ACC-301'), "
            "or select an active investigation case to ask about its rules, evidence, or missing information."
        )

    explanation = " ".join(answer_parts)
    mode = "deterministic_grounded"
    if llm_provider.is_available and facts:
        llm_reply = llm_provider.generate(
            "You are FinAgent AI, a factual financial investigation assistant. Only reference the retrieved facts provided below. Never fabricate transactions, rules, or claim confirmed fraud.",
            f"Question: {question}\n\nRetrieved Facts:\n" + "\n".join(f"- [{f['reference']}] {f['detail']}" for f in facts),
        )
        if llm_reply:
            explanation = llm_reply
            mode = "llm_grounded"

    return {
        "question": question,
        "explanation": explanation,
        "mode": mode,
        "retrieved_facts": facts,
        "source_transaction_ids": sorted(set(sources))[:20],
        "disclaimer": "Retrieved facts come directly from PostgreSQL/SQLite records. AI explanations are decision-support commentary only.",
    }
