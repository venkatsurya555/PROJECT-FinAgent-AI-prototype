from collections import defaultdict
from datetime import timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import ComplianceRule, RuleExecutionResult, Transaction
from app.services.graph_service import build_transaction_graph, detect_circular_patterns


def evaluate_compliance_rules(
    db: Session,
    *,
    target_tx_ids: Optional[set[str]] = None,
    target_accounts: Optional[set[str]] = None,
    investigation_id: Optional[int] = None,
    persist_results: bool = True,
) -> list[dict[str, Any]]:
    """
    Evaluate all enabled configurable demonstration investigation rules.
    Clearly distinguishes demonstration rules from official statutory regulations.
    """
    rules = db.query(ComplianceRule).filter(ComplianceRule.is_enabled == True).order_by(ComplianceRule.rule_code.asc()).all()
    all_txs = db.query(Transaction).order_by(Transaction.timestamp.asc()).all()

    if target_accounts:
        scoped_txs = [t for t in all_txs if t.sender_account in target_accounts or t.receiver_account in target_accounts]
    elif target_tx_ids:
        scoped_txs = [t for t in all_txs if t.transaction_id in target_tx_ids]
    else:
        scoped_txs = all_txs

    results: list[dict[str, Any]] = []
    g, _ = build_transaction_graph(db)
    cycles = detect_circular_patterns(g, max_len=6, limit=20)

    for rule in rules:
        cfg = rule.threshold_config or {}
        matched_ids: set[str] = set()
        explanation = ""
        metrics: dict[str, Any] = {}

        if rule.rule_type == "large_transaction":
            thresh = float(cfg.get("amount_threshold", 300000))
            for t in scoped_txs:
                if float(t.amount) >= thresh:
                    matched_ids.add(t.transaction_id)
            metrics = {"threshold": thresh, "matched_count": len(matched_ids)}
            explanation = (
                f"{len(matched_ids)} transaction(s) met or exceeded configured threshold INR {thresh:,.0f}."
                if matched_ids
                else f"No scoped transactions exceeded configured threshold INR {thresh:,.0f}."
            )

        elif rule.rule_type == "rapid_transfers":
            min_cnt = int(cfg.get("min_count", 3))
            win_min = int(cfg.get("window_minutes", 15))
            by_sender = defaultdict(list)
            for t in scoped_txs:
                by_sender[t.sender_account].append(t)
            for acct, tx_list in by_sender.items():
                tx_list.sort(key=lambda x: x.timestamp)
                for i in range(len(tx_list)):
                    win = [x for x in tx_list if timedelta(0) <= (x.timestamp - tx_list[i].timestamp) <= timedelta(minutes=win_min)]
                    if len(win) >= min_cnt:
                        matched_ids.update(x.transaction_id for x in win)
            metrics = {"min_count": min_cnt, "window_minutes": win_min, "matched_count": len(matched_ids)}
            explanation = (
                f"Detected rapid transfer burst (>= {min_cnt} outgoing within {win_min} min) across {len(matched_ids)} transaction(s)."
                if matched_ids
                else f"No rapid burst (>= {min_cnt} outgoing within {win_min} min) found in scope."
            )

        elif rule.rule_type == "fan_out":
            min_dst = int(cfg.get("min_distinct_receivers", 4))
            win_hrs = int(cfg.get("window_hours", 48))
            by_sender = defaultdict(list)
            for t in scoped_txs:
                by_sender[t.sender_account].append(t)
            fan_accounts = []
            for acct, tx_list in by_sender.items():
                tx_list.sort(key=lambda x: x.timestamp)
                for i in range(len(tx_list)):
                    win = [x for x in tx_list if timedelta(0) <= (x.timestamp - tx_list[i].timestamp) <= timedelta(hours=win_hrs)]
                    dsts = {x.receiver_account for x in win}
                    if len(dsts) >= min_dst:
                        fan_accounts.append(acct)
                        matched_ids.update(x.transaction_id for x in win)
            metrics = {"min_distinct_receivers": min_dst, "window_hours": win_hrs, "accounts": sorted(set(fan_accounts))}
            explanation = (
                f"Account(s) {', '.join(sorted(set(fan_accounts)))} transferred to >= {min_dst} distinct accounts within {win_hrs}h."
                if matched_ids
                else f"No account transferred to >= {min_dst} distinct receivers within {win_hrs}h."
            )

        elif rule.rule_type == "circular_movement":
            relevant_cycles = []
            for c in cycles:
                if not target_accounts or any(a in target_accounts for a in c):
                    relevant_cycles.append(c)
                    for i in range(len(c)):
                        u, v = c[i], c[(i + 1) % len(c)]
                        if g.has_edge(u, v):
                            matched_ids.update(g[u][v]["tx_ids"])
            metrics = {"cycle_count": len(relevant_cycles), "cycles": relevant_cycles[:5]}
            explanation = (
                f"Detected {len(relevant_cycles)} directed circular transfer cycle(s) involving {len(matched_ids)} transaction(s)."
                if relevant_cycles
                else "No directed circular transfer patterns detected for the accounts in scope."
            )

        elif rule.rule_type == "high_frequency":
            min_tx = int(cfg.get("min_transactions_24h", 5))
            by_acct = defaultdict(list)
            for t in scoped_txs:
                by_acct[t.sender_account].append(t)
            active_accts = []
            for acct, tx_list in by_acct.items():
                tx_list.sort(key=lambda x: x.timestamp)
                for i in range(len(tx_list)):
                    win = [x for x in tx_list if timedelta(0) <= (x.timestamp - tx_list[i].timestamp) <= timedelta(hours=24)]
                    if len(win) >= min_tx:
                        active_accts.append(acct)
                        matched_ids.update(x.transaction_id for x in win)
            metrics = {"min_transactions_24h": min_tx, "accounts": sorted(set(active_accts))}
            explanation = (
                f"Account(s) {', '.join(sorted(set(active_accts)))} reached >= {min_tx} outgoing transfers in 24h."
                if matched_ids
                else f"No account reached >= {min_tx} outgoing transfers within 24h."
            )

        elif rule.rule_type == "transaction_splitting":
            target = float(cfg.get("target_threshold", 300000))
            lo = target * float(cfg.get("lower_ratio", 0.60))
            hi = target * float(cfg.get("upper_ratio", 0.99))
            min_cnt = int(cfg.get("min_count", 3))
            win_hrs = int(cfg.get("window_hours", 24))
            by_sender = defaultdict(list)
            for t in scoped_txs:
                if lo <= float(t.amount) <= hi:
                    by_sender[t.sender_account].append(t)
            for acct, tx_list in by_sender.items():
                tx_list.sort(key=lambda x: x.timestamp)
                for i in range(len(tx_list)):
                    win = [x for x in tx_list if timedelta(0) <= (x.timestamp - tx_list[i].timestamp) <= timedelta(hours=win_hrs)]
                    if len(win) >= min_cnt:
                        matched_ids.update(x.transaction_id for x in win)
            metrics = {"band_low": round(lo, 2), "band_high": round(hi, 2), "min_count": min_cnt, "window_hours": win_hrs}
            explanation = (
                f"Detected repeated transfers inside INR {lo:,.0f}-{hi:,.0f} band ({len(matched_ids)} transaction(s)) within {win_hrs}h."
                if matched_ids
                else f"No repeated splitting pattern detected in INR {lo:,.0f}-{hi:,.0f} band."
            )

        else:
            explanation = f"Unsupported custom rule_type '{rule.rule_type}' skipped."

        triggered = len(matched_ids) > 0
        sorted_ids = sorted(matched_ids)[:30]
        if persist_results:
            rec = RuleExecutionResult(
                rule_id=rule.id,
                rule_code=rule.rule_code,
                investigation_id=investigation_id,
                transaction_ids=sorted_ids,
                triggered=triggered,
                explanation=explanation,
                metrics=metrics,
            )
            db.add(rec)

        results.append({
            "rule_id": rule.id,
            "rule_code": rule.rule_code,
            "rule_name": rule.name,
            "category": rule.category,
            "rule_type": rule.rule_type,
            "severity": rule.severity,
            "triggered": triggered,
            "transaction_ids": sorted_ids,
            "explanation": explanation,
            "metrics": metrics,
            "is_demo_rule": bool(rule.is_demo_rule),
            "reference_note": rule.reference_note,
        })

    if persist_results:
        db.commit()
    return results
