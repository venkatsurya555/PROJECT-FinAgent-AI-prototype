from datetime import datetime
from typing import Any, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field


# --- Auth & Users ---
class UserRegister(BaseModel):
    email: EmailStr
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    role_name: str = Field(default="Financial Investigator")
    department: str = Field(default="Financial Crime Intelligence")


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: str
    role_name: str
    permissions: list[str] = []
    department: str
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Transactions ---
class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    transaction_id: str
    timestamp: datetime
    sender_account: str
    receiver_account: str
    amount: float
    currency: str
    transaction_type: str
    channel: str
    category: str
    location: str
    description: str
    risk_status: str
    anomaly_score: float
    is_suspicious: bool
    import_batch_id: Optional[int] = None


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    total: int
    page: int
    page_size: int
    total_pages: int


# --- Alerts ---
class AlertOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    alert_code: str
    transaction_id: str
    account_ids: list[str]
    detection_type: str
    triggered_indicators: list[str]
    explanation: str
    anomaly_score: float
    severity: str
    status: str
    supporting_transaction_ids: list[str]
    detection_metadata: dict[str, Any]
    detected_at: datetime


class DetectionRunRequest(BaseModel):
    contamination: Optional[float] = Field(default=None, ge=0.01, le=0.45)
    large_tx_multiplier: Optional[float] = Field(default=None, ge=1.5, le=20.0)
    rapid_window_minutes: Optional[int] = Field(default=None, ge=1, le=180)
    rapid_tx_count: Optional[int] = Field(default=None, ge=2, le=20)
    split_window_hours: Optional[int] = Field(default=None, ge=1, le=168)
    split_min_count: Optional[int] = Field(default=None, ge=2, le=20)
    recompute: bool = True


# --- Investigations ---
class InvestigationCreate(BaseModel):
    title: Optional[str] = None
    description: str = ""
    alert_id: Optional[int] = None
    primary_transaction_id: Optional[str] = None
    primary_accounts: list[str] = []
    priority: Optional[str] = None
    assigned_to_id: Optional[int] = None


class InvestigationAssign(BaseModel):
    user_id: int
    role_in_case: str = "lead_investigator"


class HumanDecisionCreate(BaseModel):
    decision: str  # approve | reject | escalate | request_more_evidence | close | comment
    comments: str = ""


class ComplianceRuleCreate(BaseModel):
    rule_code: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=3, max_length=255)
    description: str
    category: str = "transaction_monitoring"
    rule_type: str  # large_transaction | rapid_transfers | fan_out | circular_movement | high_frequency | transaction_splitting
    threshold_config: dict[str, Any]
    severity: str = "medium"
    is_enabled: bool = True
    reference_note: str = "Configurable demonstration investigation rule — NOT an official statutory or regulatory determination."


class ComplianceRuleUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    threshold_config: Optional[dict[str, Any]] = None
    severity: Optional[str] = None
    is_enabled: Optional[bool] = None
    reference_note: Optional[str] = None


class AskFinAgentRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    investigation_id: Optional[int] = None
    account_id: Optional[str] = None
    transaction_id: Optional[str] = None
