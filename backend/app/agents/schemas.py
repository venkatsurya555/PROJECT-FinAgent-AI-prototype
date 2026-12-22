from typing import Any, Optional
from pydantic import BaseModel, Field


class DetectionAgentOutput(BaseModel):
    agent_name: str = "Detection Agent"
    alert_code: Optional[str] = None
    primary_transaction_id: Optional[str] = None
    detection_type: str
    anomaly_score: float = Field(..., ge=0.0, le=1.0)
    severity: str
    triggered_indicators: list[str] = []
    explanation: str
    supporting_transaction_ids: list[str] = []
    disclaimer: str = "Anomalies are statistical/pattern indicators, NOT confirmed fraud."


class EvidenceAgentOutput(BaseModel):
    agent_name: str = "Evidence Agent"
    collected_count: int
    source_transaction_ids: list[str] = []
    evidence_codes: list[str] = []
    timeline_events: list[dict[str, Any]] = []
    account_histories_summary: list[dict[str, Any]] = []
    summary: str


class RelationshipAgentOutput(BaseModel):
    agent_name: str = "Relationship Agent"
    connected_accounts: list[str] = []
    node_count: int = 0
    edge_count: int = 0
    cycles_detected: list[list[str]] = []
    suspicious_chains: list[dict[str, Any]] = []
    highest_centrality_account: Optional[str] = None
    summary: str


class ComplianceAgentOutput(BaseModel):
    agent_name: str = "Compliance Agent"
    rules_evaluated: int = 0
    rules_triggered: int = 0
    triggered_rules: list[dict[str, Any]] = []
    all_results: list[dict[str, Any]] = []
    summary: str
    disclaimer: str = "All evaluated rules are configurable demonstration investigation rules, not official regulatory citations or legal determinations."


class RiskAnalysisAgentOutput(BaseModel):
    agent_name: str = "Risk Analysis Agent"
    risk_score: float = Field(..., ge=0.0, le=100.0)
    priority_category: str
    contributing_factors: list[dict[str, Any]] = []
    supporting_evidence_codes: list[str] = []
    missing_evidence: list[str] = []
    conflicting_evidence: list[str] = []
    explanation: str
    scoring_methodology: str = "Weighted multi-factor heuristic indicator (0-100). Not a calibrated probability of fraud or criminal activity."


class ReportAgentOutput(BaseModel):
    agent_name: str = "Report Agent"
    report_code: Optional[str] = None
    executive_summary: str
    uncertainty_and_limitations: list[str] = []
    recommended_next_steps: list[str] = []
    key_evidence_references: list[str] = []
