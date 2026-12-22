from datetime import datetime, timezone
import time
from typing import Any, Callable, Optional, TypedDict
import uuid

from langgraph.graph import END, START, StateGraph
from sqlalchemy.orm import Session

from app.agents.schemas import (
    ComplianceAgentOutput,
    DetectionAgentOutput,
    EvidenceAgentOutput,
    RelationshipAgentOutput,
    ReportAgentOutput,
    RiskAnalysisAgentOutput,
)
from app.models import (
    Account,
    AgentExecution,
    AgentFinding,
    Alert,
    Evidence,
    Investigation,
    RiskAssessment,
    Transaction,
)
from app.services.audit import record_audit_event
from app.services.compliance import evaluate_compliance_rules
from app.services.graph_service import (
    build_transaction_graph,
    detect_circular_patterns,
    trace_funds_between_accounts,
)
from app.services.llm_provider import llm_provider


class InvestigationState(TypedDict, total=False):
    investigation_id: int
    case_code: str
    alert_id: Optional[int]
    primary_tx_id: Optional[str]
    primary_accounts: list[str]
    detection: dict[str, Any]
    evidence: dict[str, Any]
    relationship: dict[str, Any]
    compliance: dict[str, Any]
    risk: dict[str, Any]
    report: dict[str, Any]
    errors: list[str]
    stage_status: dict[str, str]


def _run_with_tracking(
    db: Session,
    investigation_id: int,
    agent_name: str,
    stage: int,
    input_summary: dict[str, Any],
    fn: Callable[[list[str]], tuple[dict[str, Any], str, list[str]]],
    max_retries: int = 2,
) -> dict[str, Any]:
    """Execute one agent node with timing, structured logs, retries, and DB persistence."""
    started = datetime.now(timezone.utc)
    exec_rec = AgentExecution(
        investigation_id=investigation_id,
        agent_name=agent_name,
        execution_stage=stage,
        status="running",
        input_summary=input_summary,
        attempt=1,
        mode="llm_assisted" if llm_provider.is_available else "deterministic",
        started_at=started,
        logs=[f"[{started.strftime('%H:%M:%S')}] Starting {agent_name} (stage {stage})"],
    )
    db.add(exec_rec)
    db.commit()
    db.refresh(exec_rec)

    last_err: Optional[str] = None
    for attempt in range(1, max_retries + 1):
        t0 = time.perf_counter()
        logs = list(exec_rec.logs or [])
        if attempt > 1:
            exec_rec.status = "retrying"
            exec_rec.attempt = attempt
            logs.append(f"Retrying {agent_name} (attempt {attempt}/{max_retries})")
            db.commit()
        try:
            output_dict, title_summary, source_tx_ids = fn(logs)
            duration_ms = int((time.perf_counter() - t0) * 1000)
            finished = datetime.now(timezone.utc)
            logs.append(f"[{finished.strftime('%H:%M:%S')}] Completed {agent_name} in {duration_ms}ms")

            exec_rec.status = "completed"
            exec_rec.output_summary = output_dict
            exec_rec.duration_ms = duration_ms
            exec_rec.logs = logs
            exec_rec.error_message = None
            exec_rec.completed_at = finished

            db.add(AgentFinding(
                investigation_id=investigation_id,
                agent_execution_id=exec_rec.id,
                agent_name=agent_name,
                finding_type=f"stage_{stage}_output",
                title=title_summary[:240],
                summary=output_dict.get("summary") or output_dict.get("explanation") or output_dict.get("executive_summary", ""),
                structured_data=output_dict,
                confidence_note=(
                    "Hybrid deterministic + optional LLM commentary"
                    if llm_provider.is_available
                    else "Deterministic analytical output derived strictly from database records"
                ),
                source_transaction_ids=source_tx_ids[:25],
            ))
            db.commit()
            return output_dict
        except Exception as exc:
            last_err = str(exc)
            logs.append(f"ERROR attempt {attempt}: {last_err}")
            exec_rec.logs = logs
            exec_rec.error_message = last_err
            db.commit()

    exec_rec.status = "failed"
    exec_rec.completed_at = datetime.now(timezone.utc)
    db.commit()
    raise RuntimeError(f"{agent_name} failed after {max_retries} attempt(s): {last_err}")


def _create_evidence_once(
    db: Session,
    *,
    investigation_id: int,
    evidence_type: str,
    title: str,
    source_transaction_ids: list[str],
    description: str,
    source_reference: str,
    verification_status: str = "verified_record",
    is_ai_generated: bool = False,
    metadata_json: Optional[dict[str, Any]] = None,
) -> Evidence:
    ev = Evidence(
        evidence_code=f"EVD-{uuid.uuid4().hex[:8].upper()}",
        investigation_id=investigation_id,
        evidence_type=evidence_type,
        title=title[:250],
        source_transaction_ids=source_transaction_ids,
        description=description,
        source_reference=source_reference[:250],
        verification_status=verification_status,
        is_ai_generated=is_ai_generated,
        metadata_json=metadata_json or {},
    )
    db.add(ev)
    db.flush()
    return ev


def run_multi_agent_investigation(
    db: Session,
    investigation: Investigation,
    *,
    actor_email: str = "system@finagent.local",
    actor_id: Optional[int] = None,
) -> dict[str, Any]:
    """
    Executes the 6 specialized agents sequentially with shared typed state using LangGraph StateGraph.
    Re-running clears previous run artifacts for the same investigation so state stays consistent.
    """
    # Clean previous agent runs/findings/evidence/risk for clean re-run
    db.query(AgentFinding).filter(AgentFinding.investigation_id == investigation.id).delete()
    db.query(AgentExecution).filter(AgentExecution.investigation_id == investigation.id).delete()
    db.query(Evidence).filter(Evidence.investigation_id == investigation.id).delete()
    db.query(RiskAssessment).filter(RiskAssessment.investigation_id == investigation.id).delete()

    investigation.status = "Investigating"
    investigation.started_at = datetime.now(timezone.utc)
    if investigation.alert:
        investigation.alert.status = "investigating"
    db.commit()

    record_audit_event(
        db,
        event_type="investigation_started",
        actor_id=actor_id,
        actor_email=actor_email,
        investigation_id=investigation.id,
        resource_type="investigation",
        resource_id=investigation.case_code,
        details={"alert_id": investigation.alert_id, "llm_enabled": llm_provider.is_available},
        commit=True,
    )

    alert: Optional[Alert] = investigation.alert
    primary_tx_id = investigation.primary_transaction_id or (alert.transaction_id if alert else None)
    primary_accounts = list(investigation.primary_accounts or (alert.account_ids if alert else []))
    if not primary_accounts and primary_tx_id:
        tx_obj = db.query(Transaction).filter(Transaction.transaction_id == primary_tx_id).first()
        if tx_obj:
            primary_accounts = [tx_obj.sender_account, tx_obj.receiver_account]
            investigation.primary_accounts = primary_accounts
            db.commit()

    # ---------- AGENT 1: DETECTION AGENT ----------
    def detection_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            logs.append(f"Analyzing alert={state.get('alert_id')} primary_tx={state.get('primary_tx_id')}")
            if alert:
                out = DetectionAgentOutput(
                    alert_code=alert.alert_code,
                    primary_transaction_id=alert.transaction_id,
                    detection_type=alert.detection_type,
                    anomaly_score=float(alert.anomaly_score),
                    severity=alert.severity,
                    triggered_indicators=list(alert.triggered_indicators or []),
                    explanation=alert.explanation,
                    supporting_transaction_ids=list(alert.supporting_transaction_ids or [alert.transaction_id]),
                )
            elif primary_tx_id:
                tx = db.query(Transaction).filter(Transaction.transaction_id == primary_tx_id).first()
                if not tx:
                    raise ValueError(f"Primary transaction {primary_tx_id} not found.")
                out = DetectionAgentOutput(
                    primary_transaction_id=tx.transaction_id,
                    detection_type="Manual Investigation Review",
                    anomaly_score=float(tx.anomaly_score),
                    severity=tx.risk_status if tx.risk_status != "normal" else "low",
                    triggered_indicators=["manual_case_escalation"] if not tx.is_suspicious else ["flagged_transaction"],
                    explanation=f"Manual investigation initiated for {tx.transaction_id} ({tx.sender_account} -> {tx.receiver_account}, {tx.currency} {tx.amount:,.2f}). Current anomaly score: {tx.anomaly_score:.2f}.",
                    supporting_transaction_ids=[tx.transaction_id],
                )
            else:
                out = DetectionAgentOutput(
                    detection_type="Account-Level Review",
                    anomaly_score=0.35,
                    severity="medium",
                    triggered_indicators=["manual_account_review"],
                    explanation=f"Account-level investigation initiated for {', '.join(primary_accounts) or 'unspecified accounts'}.",
                    supporting_transaction_ids=[],
                )

            if llm_provider.is_available:
                llm_note = llm_provider.generate(
                    "You are a financial crime detection analyst. Briefly explain why this alert warrants review without claiming confirmed fraud.",
                    out.explanation,
                )
                if llm_note:
                    out.explanation = f"{out.explanation}\n\n[LLM Synthesis]: {llm_note[:500]}"
                    logs.append("Enriched explanation via configured LLM provider.")

            _create_evidence_once(
                db,
                investigation_id=investigation.id,
                evidence_type="detection_rule_match",
                title=f"Detection Signal: {out.detection_type}",
                source_transaction_ids=out.supporting_transaction_ids,
                description=out.explanation,
                source_reference=out.alert_code or out.primary_transaction_id or investigation.case_code,
                verification_status="analytical_derived",
                is_ai_generated=False,
                metadata_json={"anomaly_score": out.anomaly_score, "indicators": out.triggered_indicators},
            )
            logs.append(f"Identified {len(out.triggered_indicators)} indicator(s), score={out.anomaly_score:.2f}")
            return out.model_dump(), f"Detection: {out.detection_type} (score {out.anomaly_score:.2f})", out.supporting_transaction_ids

        res = _run_with_tracking(
            db, investigation.id, "Detection Agent", 1,
            {"alert_id": state.get("alert_id"), "primary_tx_id": state.get("primary_tx_id")},
            _exec,
        )
        return {"detection": res, "stage_status": {**state.get("stage_status", {}), "Detection Agent": "completed"}}

    # ---------- AGENT 2: EVIDENCE AGENT ----------
    def evidence_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            det_txs = set(state.get("detection", {}).get("supporting_transaction_ids") or [])
            if primary_tx_id:
                det_txs.add(primary_tx_id)
            acct_set = set(primary_accounts)

            # Retrieve actual DB transactions linked to accounts or supporting IDs
            all_txs = db.query(Transaction).order_by(Transaction.timestamp.asc()).all()
            related_txs = [
                t for t in all_txs
                if t.transaction_id in det_txs or t.sender_account in acct_set or t.receiver_account in acct_set
            ]
            # Keep most relevant up to 35
            prioritized = [t for t in related_txs if t.transaction_id in det_txs] + [t for t in related_txs if t.transaction_id not in det_txs]
            related_txs = sorted(prioritized[:35], key=lambda x: x.timestamp)

            logs.append(f"Retrieved {len(related_txs)} traceable source transaction(s) from database.")
            evidence_codes: list[str] = []
            timeline: list[dict[str, Any]] = []

            for tx in related_txs[:15]:
                ev = _create_evidence_once(
                    db,
                    investigation_id=investigation.id,
                    evidence_type="source_transaction",
                    title=f"Transaction {tx.transaction_id}: {tx.sender_account} -> {tx.receiver_account}",
                    source_transaction_ids=[tx.transaction_id],
                    description=(
                        f"{tx.currency} {tx.amount:,.2f} via {tx.channel} ({tx.transaction_type}) at "
                        f"{tx.timestamp.isoformat()}. Category: {tx.category}. Location: {tx.location}."
                    ),
                    source_reference=f"transactions:{tx.transaction_id}",
                    verification_status="verified_record",
                    is_ai_generated=False,
                    metadata_json={
                        "amount": float(tx.amount),
                        "currency": tx.currency,
                        "sender": tx.sender_account,
                        "receiver": tx.receiver_account,
                        "timestamp": tx.timestamp.isoformat(),
                        "is_suspicious": tx.is_suspicious,
                    },
                )
                evidence_codes.append(ev.evidence_code)
                timeline.append({
                    "timestamp": tx.timestamp.isoformat(),
                    "transaction_id": tx.transaction_id,
                    "from": tx.sender_account,
                    "to": tx.receiver_account,
                    "amount": float(tx.amount),
                    "currency": tx.currency,
                    "evidence_code": ev.evidence_code,
                    "flagged": bool(tx.is_suspicious),
                })

            acct_summaries = []
            for acct_no in sorted(acct_set):
                acct = db.query(Account).filter(Account.account_number == acct_no).first()
                if acct:
                    ev = _create_evidence_once(
                        db,
                        investigation_id=investigation.id,
                        evidence_type="account_history",
                        title=f"Account History Summary: {acct.account_number}",
                        source_transaction_ids=[t.transaction_id for t in related_txs if t.sender_account == acct_no or t.receiver_account == acct_no][:15],
                        description=(
                            f"Holder: {acct.holder_name} ({acct.account_type}, {acct.institution}). "
                            f"Transactions: {acct.tx_count}. Incoming: INR {acct.total_incoming:,.2f}. "
                            f"Outgoing: INR {acct.total_outgoing:,.2f}. Baseline avg: INR {acct.baseline_avg_amount:,.2f}."
                        ),
                        source_reference=f"accounts:{acct.account_number}",
                        verification_status="verified_record",
                        is_ai_generated=False,
                    )
                    evidence_codes.append(ev.evidence_code)
                    acct_summaries.append({
                        "account_number": acct.account_number,
                        "holder_name": acct.holder_name,
                        "tx_count": acct.tx_count,
                        "total_incoming": acct.total_incoming,
                        "total_outgoing": acct.total_outgoing,
                        "baseline_avg": acct.baseline_avg_amount,
                    })

            tx_ids_all = [t.transaction_id for t in related_txs]
            out = EvidenceAgentOutput(
                collected_count=len(evidence_codes),
                source_transaction_ids=tx_ids_all,
                evidence_codes=evidence_codes,
                timeline_events=timeline,
                account_histories_summary=acct_summaries,
                summary=(
                    f"Collected {len(evidence_codes)} verified evidence record(s) linked to "
                    f"{len(tx_ids_all)} actual transaction(s) and {len(acct_summaries)} account history summary/summaries."
                ),
            )
            return out.model_dump(), f"Collected {len(evidence_codes)} Verified Evidence Records", tx_ids_all

        res = _run_with_tracking(
            db, investigation.id, "Evidence Agent", 2,
            {"accounts": primary_accounts, "seed_tx_count": len(state.get("detection", {}).get("supporting_transaction_ids", []))},
            _exec,
        )
        return {"evidence": res, "stage_status": {**state.get("stage_status", {}), "Evidence Agent": "completed"}}

    # ---------- AGENT 3: RELATIONSHIP AGENT ----------
    def relationship_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            g, _ = build_transaction_graph(db)
            acct_set = set(primary_accounts)
            connected: set[str] = set(acct_set)
            for a in acct_set:
                if a in g:
                    connected.update(g.predecessors(a))
                    connected.update(g.successors(a))

            sub = g.subgraph(connected) if connected else g
            all_cycles = detect_circular_patterns(g, max_len=6, limit=20)
            relevant_cycles = [c for c in all_cycles if any(a in acct_set for a in c)] if acct_set else all_cycles[:5]

            suspicious_chains = []
            for a in sorted(acct_set)[:2]:
                tr = trace_funds_between_accounts(db, a, max_hops=3)
                for p in tr.get("paths", [])[:4]:
                    if p["hop_count"] >= 2:
                        suspicious_chains.append(p)

            import networkx as nx
            centrality = nx.degree_centrality(g) if len(g) > 1 else {}
            highest_acct = max(connected, key=lambda n: centrality.get(n, 0.0), default=None) if connected else None

            chain_tx_ids = []
            for ch in suspicious_chains:
                for leg in ch.get("legs", []):
                    chain_tx_ids.extend(leg.get("tx_ids", []))
            for cyc in relevant_cycles:
                for i in range(len(cyc)):
                    u, v = cyc[i], cyc[(i + 1) % len(cyc)]
                    if g.has_edge(u, v):
                        chain_tx_ids.extend(g[u][v]["tx_ids"])
            chain_tx_ids = sorted(set(chain_tx_ids))[:25]

            _create_evidence_once(
                db,
                investigation_id=investigation.id,
                evidence_type="network_analysis",
                title=f"NetworkX Graph Analysis ({len(connected)} accounts, {len(relevant_cycles)} cycle(s))",
                source_transaction_ids=chain_tx_ids,
                description=(
                    f"Analyzed real transaction graph around {', '.join(sorted(acct_set))}. "
                    f"Found {len(connected)} connected account(s), {sub.number_of_edges()} directed relationship(s), "
                    f"{len(relevant_cycles)} circular pattern(s), and {len(suspicious_chains)} multi-hop transfer chain(s)."
                ),
                source_reference="networkx:directed_transaction_graph",
                verification_status="analytical_derived",
                is_ai_generated=False,
                metadata_json={"cycles": relevant_cycles, "highest_centrality_account": highest_acct},
            )
            if relevant_cycles:
                _create_evidence_once(
                    db,
                    investigation_id=investigation.id,
                    evidence_type="transaction_chain",
                    title=f"Circular Transaction Pattern Detected ({len(relevant_cycles)} cycle(s))",
                    source_transaction_ids=chain_tx_ids,
                    description=f"Directed cycle(s): {'; '.join(' -> '.join(c + [c[0]]) for c in relevant_cycles[:3])}",
                    source_reference="networkx:simple_cycles",
                    verification_status="analytical_derived",
                    is_ai_generated=False,
                )

            logs.append(f"Graph nodes={len(connected)}, edges={sub.number_of_edges()}, cycles={len(relevant_cycles)}")
            out = RelationshipAgentOutput(
                connected_accounts=sorted(connected),
                node_count=len(connected),
                edge_count=sub.number_of_edges(),
                cycles_detected=relevant_cycles,
                suspicious_chains=suspicious_chains[:6],
                highest_centrality_account=highest_acct,
                summary=(
                    f"Mapped {len(connected)} connected account(s) and {sub.number_of_edges()} transfer link(s). "
                    f"Detected {len(relevant_cycles)} circular flow pattern(s) and {len(suspicious_chains)} multi-hop chain(s)."
                    + (f" Highest centrality node: {highest_acct}." if highest_acct else "")
                ),
            )
            return out.model_dump(), f"Mapped {len(connected)} Accounts, {len(relevant_cycles)} Cycle(s)", chain_tx_ids

        res = _run_with_tracking(
            db, investigation.id, "Relationship Agent", 3,
            {"primary_accounts": primary_accounts},
            _exec,
        )
        return {"relationship": res, "stage_status": {**state.get("stage_status", {}), "Relationship Agent": "completed"}}

    # ---------- AGENT 4: COMPLIANCE AGENT ----------
    def compliance_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            scope_accounts = set(primary_accounts)
            scope_txs = set(state.get("evidence", {}).get("source_transaction_ids", []))
            results = evaluate_compliance_rules(
                db,
                target_tx_ids=scope_txs if scope_txs else None,
                target_accounts=scope_accounts if scope_accounts else None,
                investigation_id=investigation.id,
                persist_results=True,
            )
            triggered = [r for r in results if r["triggered"]]
            trig_tx_ids = sorted({tid for r in triggered for tid in r["transaction_ids"]})[:25]

            for r in triggered:
                _create_evidence_once(
                    db,
                    investigation_id=investigation.id,
                    evidence_type="compliance_rule_result",
                    title=f"Rule Match: {r['rule_code']} — {r['rule_name']}",
                    source_transaction_ids=r["transaction_ids"][:15],
                    description=f"{r['explanation']} [{r['reference_note']}]",
                    source_reference=f"compliance_rules:{r['rule_code']}",
                    verification_status="analytical_derived",
                    is_ai_generated=False,
                    metadata_json={"severity": r["severity"], "metrics": r["metrics"], "is_demo_rule": True},
                )

            logs.append(f"Evaluated {len(results)} configurable demo rule(s); {len(triggered)} triggered.")
            out = ComplianceAgentOutput(
                rules_evaluated=len(results),
                rules_triggered=len(triggered),
                triggered_rules=triggered,
                all_results=results,
                summary=(
                    f"Evaluated {len(results)} configurable demonstration investigation rule(s); "
                    f"{len(triggered)} triggered: {', '.join(r['rule_code'] for r in triggered) or 'None'}. "
                    "Note: These are demonstration rules, not statutory compliance determinations."
                ),
            )
            return out.model_dump(), f"Compliance: {len(triggered)}/{len(results)} Demo Rules Triggered", trig_tx_ids

        res = _run_with_tracking(
            db, investigation.id, "Compliance Agent", 4,
            {"scoped_accounts": primary_accounts},
            _exec,
        )
        return {"compliance": res, "stage_status": {**state.get("stage_status", {}), "Compliance Agent": "completed"}}

    # ---------- AGENT 5: RISK ANALYSIS AGENT ----------
    def risk_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            det = state.get("detection", {})
            ev = state.get("evidence", {})
            rel = state.get("relationship", {})
            comp = state.get("compliance", {})

            anomaly_pts = round(float(det.get("anomaly_score", 0.0)) * 40.0, 1)  # max 40
            cycle_pts = min(22.0, len(rel.get("cycles_detected", [])) * 18.0)
            chain_pts = min(8.0, len(rel.get("suspicious_chains", [])) * 2.5)
            network_pts = round(cycle_pts + chain_pts, 1)  # max 30
            rule_pts = round(min(20.0, len(comp.get("triggered_rules", [])) * 5.5), 1)  # max 20
            ev_pts = round(min(10.0, float(ev.get("collected_count", 0)) * 1.0), 1)  # max 10

            total_score = round(min(100.0, anomaly_pts + network_pts + rule_pts + ev_pts), 1)
            if total_score >= 78:
                category = "Critical"
            elif total_score >= 58:
                category = "High"
            elif total_score >= 35:
                category = "Medium"
            else:
                category = "Low"

            factors = [
                {
                    "factor": "Detection Anomaly Score",
                    "weight": "40%",
                    "contribution": anomaly_pts,
                    "detail": f"Base anomaly score {det.get('anomaly_score', 0):.2f} ({det.get('detection_type')})",
                },
                {
                    "factor": "Network & Flow Patterns",
                    "weight": "30%",
                    "contribution": network_pts,
                    "detail": f"{len(rel.get('cycles_detected', []))} cycle(s) and {len(rel.get('suspicious_chains', []))} multi-hop chain(s)",
                },
                {
                    "factor": "Configured Rule Matches",
                    "weight": "20%",
                    "contribution": rule_pts,
                    "detail": f"{comp.get('rules_triggered', 0)} of {comp.get('rules_evaluated', 0)} demo rules triggered",
                },
                {
                    "factor": "Evidence Coverage",
                    "weight": "10%",
                    "contribution": ev_pts,
                    "detail": f"{ev.get('collected_count', 0)} verified record(s) linked",
                },
            ]

            missing = [
                "KYC/beneficial ownership verification documents (not present in synthetic dataset).",
                "External counterparty bank statements and commercial invoice originals.",
                "Customer explanation / purpose-of-payment confirmation from account holder.",
            ]
            conflicting = []
            if comp.get("rules_triggered", 0) == 0 and float(det.get("anomaly_score", 0)) >= 0.6:
                conflicting.append("High statistical anomaly score without matching configured rules — review threshold sensitivity.")
            if not rel.get("cycles_detected") and "circular_transaction_pattern" in det.get("triggered_indicators", []):
                conflicting.append("Alert references circular flow, but current scoped subgraph did not confirm a closed cycle.")

            explanation = (
                f"Weighted risk indicator score: {total_score}/100 ({category} priority). "
                f"Driven by anomaly={anomaly_pts}, network={network_pts}, demo_rules={rule_pts}, evidence_coverage={ev_pts}. "
                f"This score prioritizes investigator review; it is NOT a statistically calibrated probability of criminal activity."
            )

            out = RiskAnalysisAgentOutput(
                risk_score=total_score,
                priority_category=category,
                contributing_factors=factors,
                supporting_evidence_codes=ev.get("evidence_codes", [])[:12],
                missing_evidence=missing,
                conflicting_evidence=conflicting,
                explanation=explanation,
            )

            db.add(RiskAssessment(
                investigation_id=investigation.id,
                risk_score=out.risk_score,
                priority_category=out.priority_category,
                contributing_factors=out.contributing_factors,
                supporting_evidence_codes=out.supporting_evidence_codes,
                missing_evidence=out.missing_evidence,
                conflicting_evidence=out.conflicting_evidence,
                explanation=out.explanation,
                scoring_methodology=out.scoring_methodology,
            ))
            investigation.risk_score = out.risk_score
            investigation.risk_category = out.priority_category
            investigation.priority = out.priority_category.lower()
            db.commit()

            logs.append(f"Computed risk indicator {total_score}/100 ({category})")
            return out.model_dump(), f"Risk Indicator: {total_score}/100 ({category} Priority)", ev.get("source_transaction_ids", [])[:15]

        res = _run_with_tracking(
            db, investigation.id, "Risk Analysis Agent", 5,
            {"anomaly_score": state.get("detection", {}).get("anomaly_score")},
            _exec,
        )
        return {"risk": res, "stage_status": {**state.get("stage_status", {}), "Risk Analysis Agent": "completed"}}

    # ---------- AGENT 6: REPORT AGENT ----------
    def report_node(state: InvestigationState) -> dict[str, Any]:
        def _exec(logs: list[str]):
            det = state.get("detection", {})
            ev = state.get("evidence", {})
            rel = state.get("relationship", {})
            comp = state.get("compliance", {})
            risk = state.get("risk", {})

            exec_summary = (
                f"Case {investigation.case_code} examined {primary_tx_id or ', '.join(primary_accounts)} "
                f"following '{det.get('detection_type')}'. The six-agent pipeline collected "
                f"{ev.get('collected_count', 0)} traceable evidence record(s), mapped {rel.get('node_count', 0)} connected account(s) "
                f"({len(rel.get('cycles_detected', []))} circular cycle(s)), and triggered "
                f"{comp.get('rules_triggered', 0)}/{comp.get('rules_evaluated', 0)} configurable demonstration rule(s). "
                f"Composite risk indicator: {risk.get('risk_score', 0)}/100 ({risk.get('priority_category', 'Low')} priority). "
                f"Findings represent explainable decision support; an authorized human investigator retains final decision authority."
            )

            if llm_provider.is_available:
                llm_summary = llm_provider.generate(
                    "Summarize these financial investigation facts concisely without claiming confirmed fraud or inventing evidence.",
                    exec_summary,
                )
                if llm_summary:
                    exec_summary = f"{exec_summary}\n\n[LLM Narrative]: {llm_summary[:600]}"

            limitations = [
                "Analysis uses synthetic transaction records only; no live bank core or KYC repository was queried.",
                "Risk indicator score (0-100) is an explainable heuristic, NOT a probability of criminal intent or confirmed fraud.",
                "Triggered compliance rules are configurable demonstration rules, not official regulatory or legal findings.",
                *risk.get("missing_evidence", []),
            ]
            next_steps = [
                "Review source transaction evidence and verify commercial purpose with counterparty/account holder.",
                "Inspect the interactive account relationship graph for circular or rapid pass-through flows.",
                "Request missing KYC / invoice documentation before escalating or closing the case.",
                "Record an authorized human investigator decision (Approve, Reject, Escalate, or Request More Evidence).",
            ]
            if risk.get("priority_category") in ("Critical", "High"):
                next_steps.insert(0, "Prioritize immediate Compliance Reviewer attention due to elevated risk indicator score.")

            out = ReportAgentOutput(
                executive_summary=exec_summary,
                uncertainty_and_limitations=limitations,
                recommended_next_steps=next_steps,
                key_evidence_references=ev.get("evidence_codes", [])[:15],
            )
            investigation.summary = exec_summary
            investigation.status = "Awaiting Review"
            investigation.completed_at = datetime.now(timezone.utc)
            db.commit()
            logs.append("Synthesized executive investigation narrative and transitioned case to 'Awaiting Review'.")
            return out.model_dump(), f"Investigation Summary Ready ({risk.get('priority_category')} Priority)", ev.get("source_transaction_ids", [])[:15]

        res = _run_with_tracking(
            db, investigation.id, "Report Agent", 6,
            {"case_code": investigation.case_code},
            _exec,
        )
        return {"report": res, "stage_status": {**state.get("stage_status", {}), "Report Agent": "completed"}}

    # Build LangGraph StateGraph
    graph = StateGraph(InvestigationState)
    graph.add_node("detection_agent", detection_node)
    graph.add_node("evidence_agent", evidence_node)
    graph.add_node("relationship_agent", relationship_node)
    graph.add_node("compliance_agent", compliance_node)
    graph.add_node("risk_analysis_agent", risk_node)
    graph.add_node("report_agent", report_node)

    graph.add_edge(START, "detection_agent")
    graph.add_edge("detection_agent", "evidence_agent")
    graph.add_edge("evidence_agent", "relationship_agent")
    graph.add_edge("relationship_agent", "compliance_agent")
    graph.add_edge("compliance_agent", "risk_analysis_agent")
    graph.add_edge("risk_analysis_agent", "report_agent")
    graph.add_edge("report_agent", END)

    compiled = graph.compile()
    initial_state: InvestigationState = {
        "investigation_id": investigation.id,
        "case_code": investigation.case_code,
        "alert_id": investigation.alert_id,
        "primary_tx_id": primary_tx_id,
        "primary_accounts": primary_accounts,
        "errors": [],
        "stage_status": {},
    }

    try:
        final_state = compiled.invoke(initial_state)
        investigation.workflow_state = {
            "stage_status": final_state.get("stage_status", {}),
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "mode": "llm_assisted" if llm_provider.is_available else "deterministic",
        }
        db.commit()
    except Exception as exc:
        investigation.workflow_state = {"error": str(exc), "failed_at": datetime.now(timezone.utc).isoformat()}
        db.commit()
        record_audit_event(
            db,
            event_type="agent_workflow_failed",
            actor_type="agent",
            investigation_id=investigation.id,
            resource_type="investigation",
            resource_id=investigation.case_code,
            details={"error": str(exc)},
            commit=True,
        )
        raise

    record_audit_event(
        db,
        event_type="agent_workflow_completed",
        actor_type="agent",
        investigation_id=investigation.id,
        resource_type="investigation",
        resource_id=investigation.case_code,
        details={
            "agents_executed": list(final_state.get("stage_status", {}).keys()),
            "risk_score": investigation.risk_score,
            "risk_category": investigation.risk_category,
            "evidence_count": final_state.get("evidence", {}).get("collected_count", 0),
        },
        commit=True,
    )

    # Auto-generate initial structured report record
    from app.services.report_builder import create_investigation_report
    create_investigation_report(db, investigation, generated_by_id=actor_id)

    return final_state
