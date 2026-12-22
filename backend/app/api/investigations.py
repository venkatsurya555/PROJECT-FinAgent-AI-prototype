import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from app.agents.orchestrator import run_multi_agent_investigation
from app.core.deps import get_current_user, require_roles
from app.db.session import get_db
from app.models import (
    AgentExecution,
    AgentFinding,
    Alert,
    Evidence,
    HumanDecision,
    Investigation,
    InvestigationAssignment,
    InvestigationReport,
    RiskAssessment,
    RuleExecutionResult,
    User,
)
from app.schemas import HumanDecisionCreate, InvestigationAssign, InvestigationCreate
from app.services.audit import record_audit_event
from app.services.llm_provider import llm_provider
from app.services.report_builder import create_investigation_report

router = APIRouter(prefix="/api", tags=["Investigations & Agents"])

DECISION_STATUS_MAP = {
    "approve": "Approved",
    "reject": "Rejected",
    "escalate": "Escalated",
    "request_more_evidence": "Investigating",
    "close": "Closed",
}


def _serialize_investigation_summary(inv: Investigation) -> dict:
    return {
        "id": inv.id,
        "case_code": inv.case_code,
        "title": inv.title,
        "description": inv.description,
        "alert_id": inv.alert_id,
        "primary_transaction_id": inv.primary_transaction_id,
        "primary_accounts": inv.primary_accounts or [],
        "status": inv.status,
        "priority": inv.priority,
        "risk_score": inv.risk_score,
        "risk_category": inv.risk_category,
        "assigned_to": (
            {"id": inv.assigned_to.id, "full_name": inv.assigned_to.full_name, "email": inv.assigned_to.email}
            if inv.assigned_to
            else None
        ),
        "created_by": (
            {"id": inv.created_by.id, "full_name": inv.created_by.full_name, "email": inv.created_by.email}
            if inv.created_by
            else None
        ),
        "summary": inv.summary,
        "started_at": inv.started_at.isoformat() if inv.started_at else None,
        "completed_at": inv.completed_at.isoformat() if inv.completed_at else None,
        "created_at": inv.created_at.isoformat(),
        "updated_at": inv.updated_at.isoformat(),
    }


@router.post("/investigations", status_code=status.HTTP_201_CREATED)
def create_investigation(
    payload: InvestigationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    alert: Optional[Alert] = None
    primary_tx = payload.primary_transaction_id
    primary_accounts = list(payload.primary_accounts or [])
    priority = payload.priority or "medium"
    title = payload.title

    if payload.alert_id:
        alert = db.query(Alert).filter(Alert.id == payload.alert_id).first()
        if not alert:
            raise HTTPException(status_code=404, detail="Referenced alert not found.")
        primary_tx = primary_tx or alert.transaction_id
        if not primary_accounts:
            primary_accounts = list(alert.account_ids or [])
        priority = payload.priority or alert.severity
        title = title or f"{alert.detection_type} — {alert.transaction_id}"

    if not title:
        title = f"Investigation on {primary_tx or ', '.join(primary_accounts) or 'Suspicious Activity'}"

    inv = Investigation(
        case_code=f"CASE-{uuid.uuid4().hex[:6].upper()}",
        title=title,
        description=payload.description or (alert.explanation if alert else ""),
        alert_id=alert.id if alert else None,
        primary_transaction_id=primary_tx,
        primary_accounts=primary_accounts,
        status="New",
        priority=priority,
        assigned_to_id=payload.assigned_to_id or current_user.id,
        created_by_id=current_user.id,
    )
    db.add(inv)
    db.flush()

    db.add(InvestigationAssignment(
        investigation_id=inv.id,
        user_id=inv.assigned_to_id,
        assigned_by_id=current_user.id,
        role_in_case="lead_investigator",
    ))
    if alert:
        alert.status = "investigating"
    db.commit()
    db.refresh(inv)

    record_audit_event(
        db,
        event_type="investigation_created",
        actor_id=current_user.id,
        actor_email=current_user.email,
        investigation_id=inv.id,
        resource_type="investigation",
        resource_id=inv.case_code,
        details={"alert_id": inv.alert_id, "primary_tx": primary_tx},
        commit=True,
    )

    return _serialize_investigation_summary(inv)


@router.get("/investigations")
def list_investigations(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Investigation).options(joinedload(Investigation.assigned_to), joinedload(Investigation.created_by))
    if status_filter and status_filter != "all":
        q = q.filter(Investigation.status == status_filter)
    if priority and priority != "all":
        q = q.filter(Investigation.priority == priority)
    items = q.order_by(Investigation.updated_at.desc()).all()
    return [_serialize_investigation_summary(i) for i in items]


@router.get("/investigations/{inv_id}")
def get_investigation_detail(
    inv_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    inv = (
        db.query(Investigation)
        .options(joinedload(Investigation.assigned_to), joinedload(Investigation.created_by), joinedload(Investigation.alert))
        .filter(Investigation.id == inv_id)
        .first()
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found.")

    agents = db.query(AgentExecution).filter(AgentExecution.investigation_id == inv_id).order_by(AgentExecution.execution_stage.asc()).all()
    findings = db.query(AgentFinding).filter(AgentFinding.investigation_id == inv_id).order_by(AgentFinding.id.asc()).all()
    evidence = db.query(Evidence).filter(Evidence.investigation_id == inv_id).order_by(Evidence.collected_at.asc()).all()
    risk = db.query(RiskAssessment).filter(RiskAssessment.investigation_id == inv_id).order_by(RiskAssessment.assessed_at.desc()).first()
    rule_results = db.query(RuleExecutionResult).filter(RuleExecutionResult.investigation_id == inv_id).all()
    reports = db.query(InvestigationReport).filter(InvestigationReport.investigation_id == inv_id).order_by(InvestigationReport.version.desc()).all()
    decisions = (
        db.query(HumanDecision)
        .options(joinedload(HumanDecision.reviewer))
        .filter(HumanDecision.investigation_id == inv_id)
        .order_by(HumanDecision.decided_at.desc())
        .all()
    )

    return {
        "investigation": _serialize_investigation_summary(inv),
        "alert": (
            {
                "id": inv.alert.id,
                "alert_code": inv.alert.alert_code,
                "transaction_id": inv.alert.transaction_id,
                "detection_type": inv.alert.detection_type,
                "severity": inv.alert.severity,
                "anomaly_score": inv.alert.anomaly_score,
                "triggered_indicators": inv.alert.triggered_indicators,
                "explanation": inv.alert.explanation,
                "supporting_transaction_ids": inv.alert.supporting_transaction_ids,
            }
            if inv.alert
            else None
        ),
        "agent_executions": [
            {
                "id": a.id,
                "agent_name": a.agent_name,
                "execution_stage": a.execution_stage,
                "status": a.status,
                "input_summary": a.input_summary,
                "output_summary": a.output_summary,
                "error_message": a.error_message,
                "attempt": a.attempt,
                "duration_ms": a.duration_ms,
                "logs": a.logs or [],
                "mode": a.mode,
                "started_at": a.started_at.isoformat() if a.started_at else None,
                "completed_at": a.completed_at.isoformat() if a.completed_at else None,
            }
            for a in agents
        ],
        "agent_findings": [
            {
                "id": f.id,
                "agent_name": f.agent_name,
                "title": f.title,
                "summary": f.summary,
                "structured_data": f.structured_data,
                "confidence_note": f.confidence_note,
                "source_transaction_ids": f.source_transaction_ids,
                "created_at": f.created_at.isoformat(),
            }
            for f in findings
        ],
        "evidence": [
            {
                "id": e.id,
                "evidence_code": e.evidence_code,
                "evidence_type": e.evidence_type,
                "title": e.title,
                "source_transaction_ids": e.source_transaction_ids,
                "description": e.description,
                "source_reference": e.source_reference,
                "verification_status": e.verification_status,
                "is_ai_generated": e.is_ai_generated,
                "metadata_json": e.metadata_json,
                "collected_at": e.collected_at.isoformat(),
            }
            for e in evidence
        ],
        "risk_assessment": (
            {
                "risk_score": risk.risk_score,
                "priority_category": risk.priority_category,
                "contributing_factors": risk.contributing_factors,
                "supporting_evidence_codes": risk.supporting_evidence_codes,
                "missing_evidence": risk.missing_evidence,
                "conflicting_evidence": risk.conflicting_evidence,
                "explanation": risk.explanation,
                "scoring_methodology": risk.scoring_methodology,
                "assessed_at": risk.assessed_at.isoformat(),
            }
            if risk
            else None
        ),
        "compliance_results": [
            {
                "rule_code": r.rule_code,
                "triggered": r.triggered,
                "explanation": r.explanation,
                "transaction_ids": r.transaction_ids,
                "metrics": r.metrics,
                "executed_at": r.executed_at.isoformat(),
            }
            for r in rule_results
        ],
        "reports": [
            {
                "id": r.id,
                "report_code": r.report_code,
                "version": r.version,
                "title": r.title,
                "generated_at": r.generated_at.isoformat(),
                "has_pdf": bool(r.pdf_path and os.path.exists(r.pdf_path)),
            }
            for r in reports
        ],
        "decisions": [
            {
                "id": d.id,
                "decision": d.decision,
                "comments": d.comments,
                "previous_status": d.previous_status,
                "new_status": d.new_status,
                "reviewer": d.reviewer.full_name if d.reviewer else "System",
                "reviewer_email": d.reviewer.email if d.reviewer else "",
                "decided_at": d.decided_at.isoformat(),
            }
            for d in decisions
        ],
    }


@router.post("/investigations/{inv_id}/start")
def start_investigation(
    inv_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    inv = db.query(Investigation).options(joinedload(Investigation.alert)).filter(Investigation.id == inv_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found.")

    try:
        run_multi_agent_investigation(
            db,
            inv,
            actor_email=current_user.email,
            actor_id=current_user.id,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Investigation workflow error: {exc}")

    return get_investigation_detail(inv_id, db, current_user)


@router.post("/investigations/{inv_id}/assign")
def assign_investigation(
    inv_id: int,
    payload: InvestigationAssign,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Compliance Reviewer")),
):
    inv = db.query(Investigation).filter(Investigation.id == inv_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found.")
    user = db.query(User).filter(User.id == payload.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Assignee user not found.")

    inv.assigned_to_id = user.id
    existing = db.query(InvestigationAssignment).filter(
        InvestigationAssignment.investigation_id == inv.id,
        InvestigationAssignment.user_id == user.id,
    ).first()
    if not existing:
        db.add(InvestigationAssignment(
            investigation_id=inv.id,
            user_id=user.id,
            assigned_by_id=current_user.id,
            role_in_case=payload.role_in_case,
        ))
    db.commit()
    record_audit_event(
        db,
        event_type="investigation_assigned",
        actor_id=current_user.id,
        actor_email=current_user.email,
        investigation_id=inv.id,
        resource_type="investigation",
        resource_id=inv.case_code,
        details={"assigned_to": user.email},
        commit=True,
    )
    return {"message": f"Assigned {inv.case_code} to {user.full_name}."}


@router.get("/agents/status")
def get_agents_status(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    agent_names = [
        ("Detection Agent", 1, "Analyzes anomalies and explains alert signals"),
        ("Evidence Agent", 2, "Collects traceable transactions & account histories"),
        ("Relationship Agent", 3, "Maps graph connections & circular flows via NetworkX"),
        ("Compliance Agent", 4, "Evaluates configurable demonstration rules"),
        ("Risk Analysis Agent", 5, "Computes explainable risk indicators & evidence gaps"),
        ("Report Agent", 6, "Synthesizes executive findings & recommended actions"),
    ]
    out = []
    for name, stage, role in agent_names:
        latest = (
            db.query(AgentExecution)
            .filter(AgentExecution.agent_name == name)
            .order_by(AgentExecution.started_at.desc())
            .first()
        )
        total_runs = db.query(AgentExecution).filter(AgentExecution.agent_name == name).count()
        out.append({
            "agent_name": name,
            "stage": stage,
            "responsibility": role,
            "total_runs": total_runs,
            "latest_status": latest.status if latest else "idle",
            "latest_duration_ms": latest.duration_ms if latest else 0,
            "latest_mode": latest.mode if latest else ("llm_assisted" if llm_provider.is_available else "deterministic"),
            "last_run_at": latest.completed_at.isoformat() if latest and latest.completed_at else None,
        })
    return {
        "llm_provider": llm_provider.provider,
        "llm_enabled": llm_provider.is_available,
        "orchestrator": "LangGraph StateGraph",
        "agents": out,
    }


@router.get("/investigations/{inv_id}/agents")
def get_investigation_agents(inv_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    execs = (
        db.query(AgentExecution)
        .filter(AgentExecution.investigation_id == inv_id)
        .order_by(AgentExecution.execution_stage.asc())
        .all()
    )
    return [
        {
            "id": e.id,
            "agent_name": e.agent_name,
            "execution_stage": e.execution_stage,
            "status": e.status,
            "input_summary": e.input_summary,
            "output_summary": e.output_summary,
            "error_message": e.error_message,
            "attempt": e.attempt,
            "duration_ms": e.duration_ms,
            "logs": e.logs or [],
            "mode": e.mode,
            "started_at": e.started_at.isoformat() if e.started_at else None,
            "completed_at": e.completed_at.isoformat() if e.completed_at else None,
        }
        for e in execs
    ]


@router.get("/investigations/{inv_id}/evidence")
def get_investigation_evidence(inv_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    items = db.query(Evidence).filter(Evidence.investigation_id == inv_id).order_by(Evidence.collected_at.asc()).all()
    return [
        {
            "id": e.id,
            "evidence_code": e.evidence_code,
            "investigation_id": e.investigation_id,
            "evidence_type": e.evidence_type,
            "title": e.title,
            "source_transaction_ids": e.source_transaction_ids,
            "description": e.description,
            "source_reference": e.source_reference,
            "verification_status": e.verification_status,
            "is_ai_generated": e.is_ai_generated,
            "metadata_json": e.metadata_json,
            "collected_at": e.collected_at.isoformat(),
        }
        for e in items
    ]


@router.get("/evidence")
def list_all_evidence(
    evidence_type: Optional[str] = Query(default=None),
    investigation_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Evidence)
    if evidence_type and evidence_type != "all":
        q = q.filter(Evidence.evidence_type == evidence_type)
    if investigation_id:
        q = q.filter(Evidence.investigation_id == investigation_id)
    items = q.order_by(Evidence.collected_at.desc()).limit(200).all()
    inv_map = {i.id: i.case_code for i in db.query(Investigation).all()}
    return [
        {
            "id": e.id,
            "evidence_code": e.evidence_code,
            "investigation_id": e.investigation_id,
            "case_code": inv_map.get(e.investigation_id, ""),
            "evidence_type": e.evidence_type,
            "title": e.title,
            "source_transaction_ids": e.source_transaction_ids,
            "description": e.description,
            "source_reference": e.source_reference,
            "verification_status": e.verification_status,
            "is_ai_generated": e.is_ai_generated,
            "metadata_json": e.metadata_json,
            "collected_at": e.collected_at.isoformat(),
        }
        for e in items
    ]


@router.post("/investigations/{inv_id}/report")
def generate_report(
    inv_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator", "Compliance Reviewer")),
):
    inv = db.query(Investigation).options(joinedload(Investigation.alert)).filter(Investigation.id == inv_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found.")
    report = create_investigation_report(db, inv, generated_by_id=current_user.id, actor_email=current_user.email)
    return {
        "id": report.id,
        "report_code": report.report_code,
        "version": report.version,
        "title": report.title,
        "report_json": report.report_json,
        "generated_at": report.generated_at.isoformat(),
        "download_url": f"/api/investigations/{inv_id}/report/pdf",
    }


@router.get("/investigations/{inv_id}/report")
def get_latest_report(
    inv_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = (
        db.query(InvestigationReport)
        .filter(InvestigationReport.investigation_id == inv_id)
        .order_by(InvestigationReport.version.desc())
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="No report has been generated for this investigation yet.")
    return {
        "id": report.id,
        "report_code": report.report_code,
        "version": report.version,
        "title": report.title,
        "report_json": report.report_json,
        "generated_at": report.generated_at.isoformat(),
        "download_url": f"/api/investigations/{inv_id}/report/pdf",
    }


@router.get("/investigations/{inv_id}/report/pdf")
def download_report_pdf(
    inv_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = (
        db.query(InvestigationReport)
        .filter(InvestigationReport.investigation_id == inv_id)
        .order_by(InvestigationReport.version.desc())
        .first()
    )
    if not report or not report.pdf_path or not os.path.exists(report.pdf_path):
        inv = db.query(Investigation).options(joinedload(Investigation.alert)).filter(Investigation.id == inv_id).first()
        if not inv:
            raise HTTPException(status_code=404, detail="Investigation not found.")
        report = create_investigation_report(db, inv, generated_by_id=current_user.id, actor_email=current_user.email)
    return FileResponse(
        path=report.pdf_path,
        media_type="application/pdf",
        filename=f"{report.report_code}.pdf",
    )


@router.get("/reports")
def list_all_reports(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    reports = db.query(InvestigationReport).order_by(InvestigationReport.generated_at.desc()).limit(100).all()
    inv_map = {i.id: i for i in db.query(Investigation).all()}
    return [
        {
            "id": r.id,
            "report_code": r.report_code,
            "investigation_id": r.investigation_id,
            "case_code": inv_map[r.investigation_id].case_code if r.investigation_id in inv_map else "",
            "status": inv_map[r.investigation_id].status if r.investigation_id in inv_map else "",
            "risk_score": inv_map[r.investigation_id].risk_score if r.investigation_id in inv_map else None,
            "version": r.version,
            "title": r.title,
            "generated_at": r.generated_at.isoformat(),
        }
        for r in reports
    ]


@router.post("/investigations/{inv_id}/decision")
def record_human_decision(
    inv_id: int,
    payload: HumanDecisionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator", "Compliance Reviewer")),
):
    inv = db.query(Investigation).options(joinedload(Investigation.alert)).filter(Investigation.id == inv_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found.")

    action = payload.decision.lower().strip()
    valid_actions = {"approve", "reject", "escalate", "request_more_evidence", "close", "comment"}
    if action not in valid_actions:
        raise HTTPException(status_code=400, detail=f"Invalid decision '{action}'. Must be one of: {', '.join(sorted(valid_actions))}.")

    # Enforce stricter RBAC for final approve/reject/close decisions
    role_name = current_user.role.name if current_user.role else ""
    if action in ("approve", "reject", "close") and role_name not in ("Administrator", "Compliance Reviewer", "Financial Investigator"):
        raise HTTPException(status_code=403, detail="Unauthorized role for final investigation decision.")

    prev_status = inv.status
    new_status = DECISION_STATUS_MAP.get(action, prev_status)
    inv.status = new_status
    if action in ("approve", "reject", "close"):
        inv.completed_at = datetime.now(timezone.utc)
        if inv.alert:
            inv.alert.status = "reviewed" if action != "reject" else "dismissed"

    dec = HumanDecision(
        investigation_id=inv.id,
        reviewer_id=current_user.id,
        decision=action,
        comments=payload.comments.strip(),
        previous_status=prev_status,
        new_status=new_status,
    )
    db.add(dec)
    db.commit()

    record_audit_event(
        db,
        event_type="human_decision_recorded" if action != "comment" else "investigator_comment_added",
        actor_id=current_user.id,
        actor_email=current_user.email,
        investigation_id=inv.id,
        resource_type="investigation",
        resource_id=inv.case_code,
        details={
            "decision": action,
            "previous_status": prev_status,
            "new_status": new_status,
            "comments": payload.comments[:300],
        },
        commit=True,
    )

    return {
        "investigation_id": inv.id,
        "case_code": inv.case_code,
        "decision": action,
        "previous_status": prev_status,
        "new_status": new_status,
        "reviewer": current_user.full_name,
        "decided_at": dec.decided_at.isoformat(),
    }
