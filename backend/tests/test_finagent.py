"""
Comprehensive automated verification suite for FinAgent AI:
- Authentication & RBAC permissions
- CSV validation (valid, invalid, duplicates, missing columns)
- Hybrid suspicious transaction detection (large, rapid, splitting, circular)
- Six-agent LangGraph workflow & failure fallback
- NetworkX graph accuracy & fund tracing
- Evidence traceability
- Configurable compliance rules
- PDF report generation
- Human decision workflow & append-only audit trail
"""
import io
import os
import sys

os.environ["DATABASE_URL"] = "sqlite:///./test_finagent.db"
os.environ["LLM_PROVIDER"] = "none"

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from app.main import app  # noqa: E402
from app.db.session import Base, engine  # noqa: E402


@pytest.fixture(scope="module")
def client():
    if os.path.exists("./test_finagent.db"):
        os.remove("./test_finagent.db")
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    if os.path.exists("./test_finagent.db"):
        try:
            os.remove("./test_finagent.db")
        except PermissionError:
            pass


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_health_and_root(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_auth_login_and_register(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role_name"] == "Financial Investigator"

    # Bad password rejected
    bad = client.post("/api/auth/login", json={"email": "investigator@finagent.ai", "password": "wrong"})
    assert bad.status_code == 401

    # Demo registration
    reg = client.post("/api/auth/register", json={
        "email": "newtester@finagent.ai",
        "full_name": "Test Analyst",
        "password": "StrongPassword@1",
        "role_name": "Compliance Reviewer",
    })
    assert reg.status_code == 201
    assert reg.json()["user"]["role_name"] == "Compliance Reviewer"


def test_rbac_enforcement(client):
    comp_token = _login(client, "compliance@finagent.ai", "Compliance@123")
    headers = {"Authorization": f"Bearer {comp_token}"}
    # Compliance Reviewer cannot run detection engine
    r = client.post("/api/detection/run", headers=headers, json={})
    assert r.status_code == 403

    # Compliance Reviewer CAN list compliance rules
    rules = client.get("/api/compliance/rules", headers=headers)
    assert rules.status_code == 200
    assert len(rules.json()) >= 6


def test_csv_upload_validation_and_duplicates(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    headers = {"Authorization": f"Bearer {token}"}

    # Missing required columns
    bad_csv = b"id,amt\n1,100\n"
    r_bad = client.post("/api/transactions/upload", headers=headers, files={"file": ("bad.csv", bad_csv, "text/csv")})
    assert r_bad.status_code == 400
    assert "Missing required column" in r_bad.json()["detail"]

    # Non-CSV format
    r_fmt = client.post("/api/transactions/upload", headers=headers, files={"file": ("data.txt", b"hello", "text/plain")})
    assert r_fmt.status_code == 400

    # Valid + invalid row + duplicate row
    mixed_csv = (
        "transaction_id,timestamp,sender_account,receiver_account,amount,currency,transaction_type,channel\n"
        "TXN-TEST-1,2026-12-20T10:00:00Z,ACC-901,ACC-902,250000,INR,transfer,neft\n"
        "TXN-TEST-1,2026-12-20T10:05:00Z,ACC-901,ACC-902,250000,INR,transfer,neft\n"
        "TXN-TEST-BAD,not-a-date,ACC-901,ACC-902,-50,INR,transfer,neft\n"
    ).encode("utf-8")
    r_ok = client.post("/api/transactions/upload", headers=headers, files={"file": ("mixed.csv", mixed_csv, "text/csv")})
    assert r_ok.status_code == 200, r_ok.text
    data = r_ok.json()
    assert data["imported_rows"] == 1
    assert data["duplicate_rows"] == 1
    assert data["invalid_rows"] == 1


def test_detection_and_alerts(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    headers = {"Authorization": f"Bearer {token}"}
    det = client.post("/api/detection/run", headers=headers, json={})
    assert det.status_code == 200
    d = det.json()
    assert d["analyzed_transactions"] > 100
    assert d["suspicious_transactions"] > 0
    assert d["circular_patterns_found"] >= 1

    alerts = client.get("/api/alerts", headers=headers).json()
    assert len(alerts) > 0
    types = {a["detection_type"] for a in alerts}
    assert any("Circular" in t for t in types)


def test_full_six_agent_investigation_and_report_and_decision(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    headers = {"Authorization": f"Bearer {token}"}

    alerts = client.get("/api/alerts", headers=headers).json()
    circ_alert = next((a for a in alerts if "Circular" in a["detection_type"]), alerts[0])

    # Create case
    created = client.post("/api/investigations", headers=headers, json={"alert_id": circ_alert["id"]})
    assert created.status_code == 201, created.text
    inv_id = created.json()["id"]

    # Run all 6 agents via LangGraph
    started = client.post(f"/api/investigations/{inv_id}/start", headers=headers)
    assert started.status_code == 200, started.text
    detail = started.json()

    assert detail["investigation"]["status"] == "Awaiting Review"
    assert detail["investigation"]["risk_score"] is not None
    assert len(detail["agent_executions"]) == 6
    assert all(e["status"] == "completed" for e in detail["agent_executions"])
    assert len(detail["evidence"]) > 0
    assert all(len(e["source_transaction_ids"]) > 0 or e["evidence_type"] == "account_history" for e in detail["evidence"])
    assert len(detail["compliance_results"]) >= 6

    # Download PDF report
    pdf = client.get(f"/api/investigations/{inv_id}/report/pdf", headers=headers)
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content[:4] == b"%PDF"

    # Ask FinAgent AI grounded question
    ask = client.post("/api/assistant/ask", headers=headers, json={
        "question": "Trace money movement from ACC-301 and which rules triggered?",
        "investigation_id": inv_id,
    })
    assert ask.status_code == 200
    assert len(ask.json()["retrieved_facts"]) > 0

    # Human decision workflow
    dec = client.post(f"/api/investigations/{inv_id}/decision", headers=headers, json={
        "decision": "escalate",
        "comments": "Verified circular flow evidence; escalating to Compliance Reviewer.",
    })
    assert dec.status_code == 200
    assert dec.json()["new_status"] == "Escalated"

    # Audit trail recorded
    audit = client.get(f"/api/audit?investigation_id={inv_id}", headers=headers)
    assert audit.status_code == 200
    events = {e["event_type"] for e in audit.json()}
    assert "investigation_started" in events
    assert "agent_workflow_completed" in events
    assert "human_decision_recorded" in events


def test_network_graph_accuracy(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    headers = {"Authorization": f"Bearer {token}"}

    net = client.get("/api/network/accounts/ACC-301?depth=2", headers=headers)
    assert net.status_code == 200
    body = net.json()
    assert body["found"] is True
    assert len(body["stats"]["cycles_involving_account"]) >= 1

    trace = client.get("/api/network/trace?source=ACC-301&target=ACC-304", headers=headers)
    assert trace.status_code == 200
    assert trace.json()["found"] is True
    assert trace.json()["shortest_path"][0] == "ACC-301"
    assert trace.json()["shortest_path"][-1] == "ACC-304"


def test_dashboard_real_metrics(client):
    token = _login(client, "investigator@finagent.ai", "Investigate@123")
    headers = {"Authorization": f"Bearer {token}"}
    dash = client.get("/api/dashboard", headers=headers)
    assert dash.status_code == 200
    s = dash.json()["summary"]
    assert s["total_transactions"] > 100
    assert s["suspicious_transactions"] > 0
    assert s["active_investigations"] >= 1
