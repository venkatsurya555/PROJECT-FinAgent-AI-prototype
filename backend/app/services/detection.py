from collections import defaultdict
from datetime import timedelta
from typing import Any, Optional
import uuid

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Alert, Transaction, User
from app.services.audit import record_audit_event
from app.services.graph_service import build_transaction_graph, detect_circular_patterns
from app.services.seed import ensure_accounts_from_transactions

settings = get_settings()


def _severity_from_score(score: float) -> str:
    if score >= 0.82:
        return "critical"
    if score >= 0.65:
        return "high"
    if score >= 0.45:
        return "medium"
    return "low"


def run_detection_engine(
    db: Session,
    *,
    user: Optional[User] = None,
    contamination: Optional[float] = None,
    large_tx_multiplier: Optional[float] = None,
    rapid_window_minutes: Optional[int] = None,
    rapid_tx_count: Optional[int] = None,
    split_window_hours: Optional[int] = None,
    split_min_count: Optional[int] = None,
    recompute: bool = True,
) -> dict[str, Any]:
    """
    Hybrid suspicious transaction detection pipeline:
    1. Account-level historical baseline deviation (never a single global threshold alone)
    2. Statistical z-score / robust IQR outlier detection
    3. Scikit-learn IsolationForest multi-feature anomaly model
    4. Rapid successive transfers (velocity burst)
    5. Multiple incoming -> rapid outgoing (pass-through / mule pattern)
    6. Transaction splitting just below configurable threshold (300,000 INR)
    7. Circular transaction patterns via NetworkX
    8. Sudden activity spike per account
    """
    contamination = float(contamination if contamination is not None else settings.DETECTION_CONTAMINATION)
    large_mult = float(large_tx_multiplier if large_tx_multiplier is not None else settings.DETECTION_LARGE_TX_MULTIPLIER)
    rapid_mins = int(rapid_window_minutes if rapid_window_minutes is not None else settings.DETECTION_RAPID_WINDOW_MINUTES)
    rapid_cnt = int(rapid_tx_count if rapid_tx_count is not None else settings.DETECTION_RAPID_TX_COUNT)
    split_hrs = int(split_window_hours if split_window_hours is not None else settings.DETECTION_SPLIT_WINDOW_HOURS)
    split_cnt = int(split_min_count if split_min_count is not None else settings.DETECTION_SPLIT_MIN_COUNT)
    split_target = 300000.0

    txs = db.query(Transaction).order_by(Transaction.timestamp.asc()).all()
    if not txs:
        return {"analyzed_transactions": 0, "alerts_created": 0, "suspicious_transactions": 0, "message": "No transactions available to analyze."}

    rows = [
        {
            "id": t.id,
            "transaction_id": t.transaction_id,
            "timestamp": t.timestamp,
            "sender_account": t.sender_account,
            "receiver_account": t.receiver_account,
            "amount": float(t.amount),
            "currency": t.currency,
            "transaction_type": t.transaction_type,
            "channel": t.channel,
            "category": t.category,
        }
        for t in txs
    ]
    df = pd.DataFrame(rows)
    df["timestamp"] = pd.to_datetime(df["timestamp"], utc=True)
    df["hour"] = df["timestamp"].dt.hour
    df["day_of_week"] = df["timestamp"].dt.day_of_week
    df["log_amount"] = np.log1p(df["amount"])

    # Account-level aggregates
    sender_counts = df.groupby("sender_account")["transaction_id"].transform("count")
    sender_median = df.groupby("sender_account")["amount"].transform("median")
    sender_std = df.groupby("sender_account")["amount"].transform("std").fillna(0.0)
    receiver_counts = df.groupby("receiver_account")["transaction_id"].transform("count")
    df["sender_tx_count"] = sender_counts
    df["receiver_tx_count"] = receiver_counts
    df["sender_median"] = sender_median
    df["amount_ratio_to_sender"] = df["amount"] / np.maximum(sender_median, 1.0)
    df["sender_zscore"] = np.where(sender_std > 1.0, (df["amount"] - sender_median) / sender_std, 0.0)

    # Time delta from previous outgoing tx by same sender
    df = df.sort_values(["sender_account", "timestamp"]).reset_index(drop=True)
    df["prev_sender_ts"] = df.groupby("sender_account")["timestamp"].shift(1)
    df["mins_since_prev_tx"] = (df["timestamp"] - df["prev_sender_ts"]).dt.total_seconds().div(60.0).fillna(9999.0)

    # Global statistical baseline (robust IQR)
    q1 = float(df["amount"].quantile(0.25))
    q3 = float(df["amount"].quantile(0.75))
    iqr = max(q3 - q1, 1.0)
    global_high_fence = max(q3 + 3.0 * iqr, float(df["amount"].median()) * 6.0)

    # Isolation Forest
    iso_scores = np.zeros(len(df))
    if len(df) >= 8:
        feature_cols = ["log_amount", "hour", "day_of_week", "sender_tx_count", "receiver_tx_count", "amount_ratio_to_sender", "mins_since_prev_tx"]
        X = df[feature_cols].replace([np.inf, -np.inf], 0.0).fillna(0.0).to_numpy()
        model = IsolationForest(
            n_estimators=150,
            contamination=min(max(contamination, 0.02), 0.35),
            random_state=42,
        )
        model.fit(X)
        raw_decision = model.decision_function(X)  # lower = more anomalous
        min_d, max_d = float(raw_decision.min()), float(raw_decision.max())
        denom = (max_d - min_d) if (max_d - min_d) > 1e-9 else 1.0
        iso_scores = np.clip(1.0 - (raw_decision - min_d) / denom, 0.0, 1.0)
        iso_preds = model.predict(X)
    else:
        iso_preds = np.ones(len(df))

    df["iso_score"] = iso_scores
    df["iso_flagged"] = iso_preds == -1

    # Graph circular detection
    g, _ = build_transaction_graph(db)
    cycles = detect_circular_patterns(g, max_len=6, limit=20)
    cycle_tx_map: dict[str, list[str]] = defaultdict(list)
    for cycle in cycles:
        c_txs: list[str] = []
        for i in range(len(cycle)):
            u, v = cycle[i], cycle[(i + 1) % len(cycle)]
            if g.has_edge(u, v):
                c_txs.extend(g[u][v]["tx_ids"])
        for tid in c_txs:
            cycle_tx_map[tid] = c_txs

    # Pattern detectors by account
    indicators_by_tx: dict[str, list[str]] = defaultdict(list)
    supporting_by_tx: dict[str, set[str]] = defaultdict(set)
    score_boost_by_tx: dict[str, float] = defaultdict(float)
    meta_by_tx: dict[str, dict[str, Any]] = defaultdict(dict)

    tx_by_sender = defaultdict(list)
    tx_by_receiver = defaultdict(list)
    for row in df.to_dict("records"):
        tx_by_sender[row["sender_account"]].append(row)
        tx_by_receiver[row["receiver_account"]].append(row)

    # 1. Rapid successive outgoing transfers
    for acct, acct_txs in tx_by_sender.items():
        acct_txs.sort(key=lambda r: r["timestamp"])
        for i in range(len(acct_txs)):
            window = [r for r in acct_txs if timedelta(0) <= (r["timestamp"] - acct_txs[i]["timestamp"]) <= timedelta(minutes=rapid_mins)]
            if len(window) >= rapid_cnt:
                w_ids = [r["transaction_id"] for r in window]
                for r in window:
                    tid = r["transaction_id"]
                    if "rapid_successive_transfers" not in indicators_by_tx[tid]:
                        indicators_by_tx[tid].append("rapid_successive_transfers")
                        score_boost_by_tx[tid] += 0.28
                        meta_by_tx[tid]["rapid_burst_count"] = len(window)
                        meta_by_tx[tid]["rapid_window_minutes"] = rapid_mins
                    supporting_by_tx[tid].update(w_ids)

    # 2. Multiple incoming followed by outgoing (pass-through / aggregation)
    for acct in set(tx_by_receiver.keys()) & set(tx_by_sender.keys()):
        inc = sorted(tx_by_receiver[acct], key=lambda r: r["timestamp"])
        out = sorted(tx_by_sender[acct], key=lambda r: r["timestamp"])
        if len(inc) >= 2 and len(out) >= 2:
            for o_tx in out:
                recent_in = [i_tx for i_tx in inc if timedelta(0) <= (o_tx["timestamp"] - i_tx["timestamp"]) <= timedelta(hours=6)]
                if len(recent_in) >= 2:
                    distinct_senders = {i_tx["sender_account"] for i_tx in recent_in}
                    if len(distinct_senders) >= 2:
                        tid = o_tx["transaction_id"]
                        if "multi_incoming_then_outgoing" not in indicators_by_tx[tid]:
                            indicators_by_tx[tid].append("multi_incoming_then_outgoing")
                            score_boost_by_tx[tid] += 0.26
                            meta_by_tx[tid]["incoming_senders_count"] = len(distinct_senders)
                        supporting_by_tx[tid].update(i_tx["transaction_id"] for i_tx in recent_in)
                        supporting_by_tx[tid].add(tid)

    # 3. Transaction splitting just below threshold
    low_band, high_band = split_target * 0.60, split_target * 0.999
    for acct, acct_txs in tx_by_sender.items():
        near_txs = [r for r in acct_txs if low_band <= r["amount"] <= high_band]
        near_txs.sort(key=lambda r: r["timestamp"])
        for i in range(len(near_txs)):
            window = [r for r in near_txs if timedelta(0) <= (r["timestamp"] - near_txs[i]["timestamp"]) <= timedelta(hours=split_hrs)]
            if len(window) >= split_cnt:
                w_ids = [r["transaction_id"] for r in window]
                for r in window:
                    tid = r["transaction_id"]
                    if "transaction_splitting" not in indicators_by_tx[tid]:
                        indicators_by_tx[tid].append("transaction_splitting")
                        score_boost_by_tx[tid] += 0.34
                        meta_by_tx[tid]["split_group_count"] = len(window)
                        meta_by_tx[tid]["split_total_amount"] = round(sum(x["amount"] for x in window), 2)
                    supporting_by_tx[tid].update(w_ids)

    # 4. Sudden account activity spike
    tx_counts_by_sender = {a: len(v) for a, v in tx_by_sender.items()}
    median_sender_vol = float(np.median(list(tx_counts_by_sender.values()))) if tx_counts_by_sender else 1.0
    for acct, acct_txs in tx_by_sender.items():
        # Check max 24h burst
        acct_txs.sort(key=lambda r: r["timestamp"])
        for i in range(len(acct_txs)):
            day_win = [r for r in acct_txs if timedelta(0) <= (r["timestamp"] - acct_txs[i]["timestamp"]) <= timedelta(hours=24)]
            if len(day_win) >= max(5, int(median_sender_vol * 2.5)):
                w_ids = [r["transaction_id"] for r in day_win]
                for r in day_win:
                    tid = r["transaction_id"]
                    if "sudden_activity_spike" not in indicators_by_tx[tid]:
                        indicators_by_tx[tid].append("sudden_activity_spike")
                        score_boost_by_tx[tid] += 0.18
                        meta_by_tx[tid]["tx_24h_count"] = len(day_win)
                    supporting_by_tx[tid].update(w_ids)

    # 5. Evaluate every transaction for account baseline deviation, global statistical outlier, circular flow, and IsolationForest
    tx_map = {t.transaction_id: t for t in txs}
    final_records: list[dict[str, Any]] = []

    for row in df.to_dict("records"):
        tid = row["transaction_id"]
        inds = list(indicators_by_tx[tid])
        boost = float(score_boost_by_tx[tid])
        meta = dict(meta_by_tx[tid])
        supporting = set(supporting_by_tx[tid])
        supporting.add(tid)

        if row["sender_tx_count"] >= 3 and row["amount_ratio_to_sender"] >= large_mult and row["amount"] >= 100000:
            inds.append("account_baseline_large_transfer")
            boost += 0.30
            meta["amount_vs_sender_median"] = round(float(row["amount_ratio_to_sender"]), 2)
        elif row["amount"] >= global_high_fence and row["amount"] >= 300000:
            inds.append("unusually_large_transaction")
            boost += 0.32
            meta["global_high_fence"] = round(global_high_fence, 2)

        if abs(row["sender_zscore"]) >= 2.5 and row["amount"] >= 100000:
            inds.append("statistical_zscore_outlier")
            boost += 0.16
            meta["sender_zscore"] = round(float(row["sender_zscore"]), 2)

        if tid in cycle_tx_map:
            inds.append("circular_transaction_pattern")
            boost += 0.42
            supporting.update(cycle_tx_map[tid])
            meta["cycle_transaction_count"] = len(cycle_tx_map[tid])

        if row["iso_flagged"] and row["iso_score"] >= 0.72:
            inds.append("isolation_forest_anomaly")
            meta["isolation_forest_score"] = round(float(row["iso_score"]), 3)

        # Deduplicate indicators
        inds = list(dict.fromkeys(inds))
        combined_score = float(np.clip(0.32 * float(row["iso_score"]) + boost, 0.0, 0.99))

        is_suspicious = (len(inds) >= 1 and combined_score >= 0.42) or ("circular_transaction_pattern" in inds) or ("transaction_splitting" in inds)

        tx_obj = tx_map[tid]
        tx_obj.anomaly_score = round(combined_score, 4)
        tx_obj.is_suspicious = is_suspicious
        tx_obj.risk_status = _severity_from_score(combined_score) if is_suspicious else "normal"

        if is_suspicious:
            if "circular_transaction_pattern" in inds:
                dtype = "Circular Transaction Pattern"
            elif "transaction_splitting" in inds:
                dtype = "Transaction Splitting Pattern"
            elif "rapid_successive_transfers" in inds and "multi_incoming_then_outgoing" in inds:
                dtype = "Pass-Through & Rapid Velocity"
            elif "rapid_successive_transfers" in inds:
                dtype = "Rapid Successive Transfers"
            elif "account_baseline_large_transfer" in inds or "unusually_large_transaction" in inds:
                dtype = "Unusually Large Transfer"
            elif "sudden_activity_spike" in inds:
                dtype = "Sudden Account Activity Spike"
            else:
                dtype = "Statistical / ML Anomaly"

            readable = [i.replace("_", " ").capitalize() for i in inds]
            explanation = (
                f"Suspicious activity indicator (NOT confirmed fraud): Transaction {tid} "
                f"({row['sender_account']} -> {row['receiver_account']}, {row['currency']} {row['amount']:,.2f}) "
                f"triggered {len(inds)} indicator(s): {', '.join(readable)}. "
                f"Hybrid anomaly score: {combined_score:.2f} (IsolationForest={row['iso_score']:.2f}). "
                f"Requires human investigator review."
            )
            final_records.append({
                "transaction_id": tid,
                "account_ids": sorted({row["sender_account"], row["receiver_account"]}),
                "detection_type": dtype,
                "triggered_indicators": inds,
                "explanation": explanation,
                "anomaly_score": round(combined_score, 4),
                "severity": _severity_from_score(combined_score),
                "supporting_transaction_ids": sorted(supporting)[:25],
                "detection_metadata": {
                    **meta,
                    "isolation_forest_score": round(float(row["iso_score"]), 3),
                    "amount": row["amount"],
                    "currency": row["currency"],
                    "sender_median": round(float(row["sender_median"]), 2),
                    "engine_thresholds": {
                        "contamination": contamination,
                        "large_tx_multiplier": large_mult,
                        "rapid_window_minutes": rapid_mins,
                        "rapid_tx_count": rapid_cnt,
                        "split_window_hours": split_hrs,
                        "split_min_count": split_cnt,
                    },
                },
            })

    # Reconcile alerts without clobbering alerts already attached to investigations
    existing_alerts = db.query(Alert).all()
    attached_tx_ids = {a.transaction_id for a in existing_alerts if a.investigations}
    existing_by_tx = {a.transaction_id: a for a in existing_alerts}

    alerts_created = 0
    alerts_updated = 0
    for rec in sorted(final_records, key=lambda r: r["anomaly_score"], reverse=True):
        tid = rec["transaction_id"]
        if tid in existing_by_tx:
            if recompute and tid not in attached_tx_ids:
                a = existing_by_tx[tid]
                a.detection_type = rec["detection_type"]
                a.triggered_indicators = rec["triggered_indicators"]
                a.explanation = rec["explanation"]
                a.anomaly_score = rec["anomaly_score"]
                a.severity = rec["severity"]
                a.supporting_transaction_ids = rec["supporting_transaction_ids"]
                a.detection_metadata = rec["detection_metadata"]
                alerts_updated += 1
        else:
            db.add(Alert(
                alert_code=f"ALT-{uuid.uuid4().hex[:8].upper()}",
                **rec,
            ))
            alerts_created += 1

    db.commit()
    ensure_accounts_from_transactions(db)

    record_audit_event(
        db,
        event_type="detection_run",
        actor_id=user.id if user else None,
        actor_email=user.email if user else "system@finagent.local",
        actor_type="user" if user else "system",
        resource_type="detection_engine",
        resource_id="hybrid_v1",
        details={
            "analyzed_transactions": len(txs),
            "suspicious_transactions": len(final_records),
            "alerts_created": alerts_created,
            "alerts_updated": alerts_updated,
            "cycles_detected": len(cycles),
        },
        commit=True,
    )

    return {
        "analyzed_transactions": len(txs),
        "suspicious_transactions": len(final_records),
        "alerts_created": alerts_created,
        "alerts_updated": alerts_updated,
        "circular_patterns_found": len(cycles),
        "thresholds_used": {
            "contamination": contamination,
            "large_tx_multiplier": large_mult,
            "rapid_window_minutes": rapid_mins,
            "rapid_tx_count": rapid_cnt,
            "split_window_hours": split_hrs,
            "split_min_count": split_cnt,
        },
        "disclaimer": "Alerts indicate statistical or pattern-based anomalies for investigation. They are NOT confirmed fraud.",
    }
