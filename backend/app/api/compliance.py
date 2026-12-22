from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, require_roles
from app.db.session import get_db
from app.models import ComplianceRule, RuleExecutionResult, User
from app.schemas import ComplianceRuleCreate, ComplianceRuleUpdate
from app.services.audit import record_audit_event
from app.services.compliance import evaluate_compliance_rules

router = APIRouter(prefix="/api/compliance", tags=["Compliance Rules"])


def _serialize_rule(r: ComplianceRule) -> dict:
    return {
        "id": r.id,
        "rule_code": r.rule_code,
        "name": r.name,
        "description": r.description,
        "category": r.category,
        "rule_type": r.rule_type,
        "threshold_config": r.threshold_config,
        "severity": r.severity,
        "is_enabled": r.is_enabled,
        "is_demo_rule": r.is_demo_rule,
        "reference_note": r.reference_note,
        "created_at": r.created_at.isoformat(),
        "updated_at": r.updated_at.isoformat(),
    }


@router.get("/rules")
def list_rules(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rules = db.query(ComplianceRule).order_by(ComplianceRule.rule_code.asc()).all()
    return [_serialize_rule(r) for r in rules]


@router.post("/rules", status_code=status.HTTP_201_CREATED)
def create_rule(
    payload: ComplianceRuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Compliance Reviewer")),
):
    existing = db.query(ComplianceRule).filter(ComplianceRule.rule_code == payload.rule_code.upper()).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Rule code '{payload.rule_code}' already exists.")
    rule = ComplianceRule(
        rule_code=payload.rule_code.upper(),
        name=payload.name,
        description=payload.description,
        category=payload.category,
        rule_type=payload.rule_type,
        threshold_config=payload.threshold_config,
        severity=payload.severity,
        is_enabled=payload.is_enabled,
        is_demo_rule=True,
        reference_note=payload.reference_note,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    record_audit_event(
        db,
        event_type="compliance_rule_created",
        actor_id=current_user.id,
        actor_email=current_user.email,
        resource_type="compliance_rule",
        resource_id=rule.rule_code,
        details={"name": rule.name, "rule_type": rule.rule_type},
        commit=True,
    )
    return _serialize_rule(rule)


@router.patch("/rules/{rule_id}")
def update_rule(
    rule_id: int,
    payload: ComplianceRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Compliance Reviewer")),
):
    rule = db.query(ComplianceRule).filter(ComplianceRule.id == rule_id).first()
    if not rule:
        raise HTTPException(status_code=404, detail="Compliance rule not found.")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(rule, field, val)
    db.commit()
    db.refresh(rule)
    record_audit_event(
        db,
        event_type="compliance_rule_updated",
        actor_id=current_user.id,
        actor_email=current_user.email,
        resource_type="compliance_rule",
        resource_id=rule.rule_code,
        details=payload.model_dump(exclude_unset=True),
        commit=True,
    )
    return _serialize_rule(rule)


@router.post("/evaluate")
def run_compliance_evaluation(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Compliance Reviewer", "Financial Investigator")),
):
    results = evaluate_compliance_rules(db, persist_results=True)
    record_audit_event(
        db,
        event_type="compliance_rules_evaluated",
        actor_id=current_user.id,
        actor_email=current_user.email,
        resource_type="compliance_engine",
        resource_id="all_rules",
        details={
            "evaluated": len(results),
            "triggered": sum(1 for r in results if r["triggered"]),
        },
        commit=True,
    )
    return {
        "disclaimer": "All rules shown are configurable demonstration investigation rules, not official regulatory rulings.",
        "results": results,
    }


@router.get("/history")
def rule_execution_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.query(RuleExecutionResult).order_by(RuleExecutionResult.executed_at.desc()).limit(60).all()
    return [
        {
            "id": r.id,
            "rule_code": r.rule_code,
            "investigation_id": r.investigation_id,
            "triggered": r.triggered,
            "explanation": r.explanation,
            "transaction_ids": r.transaction_ids,
            "metrics": r.metrics,
            "executed_at": r.executed_at.isoformat(),
        }
        for r in rows
    ]
