from datetime import datetime, timedelta, timezone
import random
from typing import Any
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    Account,
    ComplianceRule,
    Role,
    Transaction,
    User,
)
from app.services.audit import record_audit_event

DEFAULT_ROLES = [
    {
        "name": "Administrator",
        "description": "Full platform administration, rule management, detection, investigation, and audit access.",
        "permissions": [
            "transactions:upload",
            "transactions:read",
            "detection:run",
            "investigations:create",
            "investigations:start",
            "investigations:assign",
            "investigations:decide",
            "compliance:manage",
            "audit:read",
            "users:manage",
            "reports:generate",
        ],
    },
    {
        "name": "Financial Investigator",
        "description": "Investigates alerts, runs AI agent workflows, uploads data, analyzes networks, and records findings.",
        "permissions": [
            "transactions:upload",
            "transactions:read",
            "detection:run",
            "investigations:create",
            "investigations:start",
            "investigations:decide",
            "audit:read",
            "reports:generate",
        ],
    },
    {
        "name": "Compliance Reviewer",
        "description": "Reviews investigations, manages configurable compliance rules, approves/escalates/rejects decisions.",
        "permissions": [
            "transactions:read",
            "investigations:decide",
            "compliance:manage",
            "audit:read",
            "reports:generate",
        ],
    },
]

DEMO_USERS = [
    {
        "email": "admin@finagent.ai",
        "full_name": "Arjun Mehta",
        "password": "Admin@123",
        "role_name": "Administrator",
        "department": "Platform Security & Governance",
    },
    {
        "email": "investigator@finagent.ai",
        "full_name": "Priya Nair",
        "password": "Investigate@123",
        "role_name": "Financial Investigator",
        "department": "Financial Crime Investigation Unit",
    },
    {
        "email": "compliance@finagent.ai",
        "full_name": "Rohan Deshmukh",
        "password": "Compliance@123",
        "role_name": "Compliance Reviewer",
        "department": "Policy & Compliance Assurance",
    },
]

DEFAULT_COMPLIANCE_RULES = [
    {
        "rule_code": "DEMO-RULE-001",
        "name": "Large Transaction Threshold",
        "description": "Flags transfers exceeding the configured single-transaction threshold value or significantly above account baseline.",
        "category": "value_monitoring",
        "rule_type": "large_transaction",
        "threshold_config": {"amount_threshold": 300000, "currency": "INR", "baseline_multiplier": 3.5},
        "severity": "high",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration rule (not an official regulatory threshold). Adjust in Compliance Intelligence.",
    },
    {
        "rule_code": "DEMO-RULE-002",
        "name": "Rapid Multiple Transfers",
        "description": "Identifies accounts executing multiple outgoing transfers within a short rolling time window.",
        "category": "velocity_monitoring",
        "rule_type": "rapid_transfers",
        "threshold_config": {"min_count": 3, "window_minutes": 15},
        "severity": "high",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration velocity rule for investigation triage. Not a statutory mandate.",
    },
    {
        "rule_code": "DEMO-RULE-003",
        "name": "Multi-Account Fan-Out / Pass-Through",
        "description": "Flags accounts sending funds to many distinct beneficiary accounts or rapidly forwarding incoming funds.",
        "category": "network_monitoring",
        "rule_type": "fan_out",
        "threshold_config": {"min_distinct_receivers": 4, "window_hours": 48},
        "severity": "medium",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration graph rule. High fan-out may also occur in legitimate payroll or vendor disbursements.",
    },
    {
        "rule_code": "DEMO-RULE-004",
        "name": "Circular Money Movement",
        "description": "Detects directed cycles where funds travel through a chain of accounts and return toward the originating account.",
        "category": "network_monitoring",
        "rule_type": "circular_movement",
        "threshold_config": {"min_cycle_length": 3, "max_cycle_length": 6},
        "severity": "critical",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration cycle-detection rule. Requires human review to verify commercial legitimacy.",
    },
    {
        "rule_code": "DEMO-RULE-005",
        "name": "Unusual Transaction Frequency",
        "description": "Flags accounts whose daily or period transaction count significantly exceeds the dataset median.",
        "category": "behavioral_monitoring",
        "rule_type": "high_frequency",
        "threshold_config": {"min_transactions_24h": 5, "spike_multiplier": 3.0},
        "severity": "medium",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration frequency rule based on internal transaction data.",
    },
    {
        "rule_code": "DEMO-RULE-006",
        "name": "Repeated Transaction Splitting",
        "description": "Flags repeated transfers just below the single-transaction threshold executed within a defined window.",
        "category": "structuring_indicator",
        "rule_type": "transaction_splitting",
        "threshold_config": {"target_threshold": 300000, "lower_ratio": 0.60, "upper_ratio": 0.99, "min_count": 3, "window_hours": 24},
        "severity": "high",
        "is_enabled": True,
        "is_demo_rule": True,
        "reference_note": "Configurable demonstration splitting indicator rule. Never confirms intent or illegality without human investigation.",
    },
]

SYNTHETIC_ACCOUNTS = {
    "ACC-001": ("Kiran Trading Pvt Ltd", "business", "Apex Synthetic Bank"),
    "ACC-002": ("Meridian Logistics LLP", "business", "National Demo Bank"),
    "ACC-003": ("Solstice Digital Services", "business", "Metro Commercial Bank"),
    "ACC-004": ("Vanguard Supply Co", "business", "Apex Synthetic Bank"),
    "ACC-005": ("Northstar Retail Ventures", "business", "Civic Trust Bank"),
    "ACC-006": ("Aether Tech Solutions", "business", "Metro Commercial Bank"),
    "ACC-007": ("Orion Holdings Group", "corporate", "Global Demo Bank"),
    "ACC-008": ("Vertex Consulting Partners", "business", "Civic Trust Bank"),
    "ACC-009": ("Pulse Healthcare Clinic", "business", "National Demo Bank"),
    "ACC-010": ("Harbor Foods Exports", "business", "Apex Synthetic Bank"),
    "ACC-011": ("R. Sharma (Individual)", "personal", "Metro Commercial Bank"),
    "ACC-012": ("N. Kapoor (Individual)", "personal", "National Demo Bank"),
    "ACC-013": ("S. Verma (Individual)", "personal", "Civic Trust Bank"),
    "ACC-014": ("M. Iyer (Individual)", "personal", "Apex Synthetic Bank"),
    "ACC-015": ("P. Kulkarni (Individual)", "personal", "Global Demo Bank"),
    "ACC-016": ("D. Chatterjee (Individual)", "personal", "Metro Commercial Bank"),
    "ACC-101": ("Horizon Shell Imports", "business", "Offshore Demo Bank"),
    "ACC-102": ("Delta Bridge Capital", "corporate", "Global Demo Bank"),
    "ACC-103": ("Crestline Clearing Hub", "corporate", "Offshore Demo Bank"),
    "ACC-104": ("Obsidian Trade Links", "business", "Apex Synthetic Bank"),
    "ACC-105": ("Zephyr Quick Payments", "business", "Metro Commercial Bank"),
    "ACC-201": ("Mule-Sim Alpha Wallet", "personal", "Digital Wallet Demo"),
    "ACC-202": ("Mule-Sim Beta Wallet", "personal", "Digital Wallet Demo"),
    "ACC-203": ("Mule-Sim Gamma Wallet", "personal", "Digital Wallet Demo"),
    "ACC-204": ("Mule-Sim Delta Wallet", "personal", "Digital Wallet Demo"),
    "ACC-205": ("Mule-Sim Epsilon Wallet", "personal", "Digital Wallet Demo"),
    "ACC-301": ("Loop-A Enterprises", "business", "Global Demo Bank"),
    "ACC-302": ("Loop-B Distributors", "business", "Offshore Demo Bank"),
    "ACC-303": ("Loop-C Brokerage", "business", "Civic Trust Bank"),
    "ACC-304": ("Loop-D Holdings", "corporate", "National Demo Bank"),
}


def seed_roles_users_rules(db: Session) -> None:
    role_map: dict[str, Role] = {}
    for r in DEFAULT_ROLES:
        existing = db.query(Role).filter(Role.name == r["name"]).first()
        if not existing:
            existing = Role(**r)
            db.add(existing)
            db.flush()
        role_map[r["name"]] = existing

    for u in DEMO_USERS:
        existing = db.query(User).filter(User.email == u["email"]).first()
        if not existing:
            user = User(
                email=u["email"],
                full_name=u["full_name"],
                hashed_password=hash_password(u["password"]),
                role_id=role_map[u["role_name"]].id,
                department=u["department"],
                is_active=True,
            )
            db.add(user)
            db.flush()

    for rule in DEFAULT_COMPLIANCE_RULES:
        existing = db.query(ComplianceRule).filter(ComplianceRule.rule_code == rule["rule_code"]).first()
        if not existing:
            db.add(ComplianceRule(**rule))

    db.commit()


def generate_synthetic_transactions(seed: int = 42, include_suspicious: bool = True) -> list[dict[str, Any]]:
    """
    Generate internally consistent synthetic banking transactions covering:
    - Normal business/personal baseline activity
    - Unusual high-value transfers (relative to account baseline)
    - Rapid successive transaction bursts
    - Transaction splitting just below INR 300,000
    - Multiple incoming -> rapid outgoing (pass-through / fan-out)
    - Circular money movement cycle (ACC-301 -> ACC-302 -> ACC-303 -> ACC-304 -> ACC-301)
    - Sudden spike in account activity
    """
    rng = random.Random(seed)
    base_time = datetime(2026, 12, 1, 9, 0, 0, tzinfo=timezone.utc)
    txs: list[dict[str, Any]] = []
    idx = 10001

    def add_tx(sender, receiver, amount, ts, tx_type="transfer", channel="digital_payment", category="vendor_payment", location="Mumbai", desc="Standard transfer"):
        nonlocal idx
        txs.append({
            "transaction_id": f"TXN-{idx}",
            "timestamp": ts.isoformat().replace("+00:00", "Z"),
            "sender_account": sender,
            "receiver_account": receiver,
            "amount": round(float(amount), 2),
            "currency": "INR",
            "transaction_type": tx_type,
            "channel": channel,
            "category": category,
            "location": location,
            "description": desc,
        })
        idx += 1

    normal_accounts = [f"ACC-00{i}" for i in range(1, 10)] + [f"ACC-0{i}" for i in range(10, 17)]
    categories = ["vendor_payment", "payroll", "subscription", "retail_purchase", "invoice_settlement", "utility"]
    channels = ["digital_payment", "neft", "imps", "rtgs", "upi"]
    locations = ["Mumbai", "Bengaluru", "Delhi", "Hyderabad", "Pune", "Chennai"]

    # 1. Normal baseline transactions (115 records across 20 days)
    for d in range(20):
        day_txs = rng.randint(4, 7)
        for _ in range(day_txs):
            s = rng.choice(normal_accounts)
            r = rng.choice([a for a in normal_accounts if a != s])
            amt = rng.uniform(3500, 58000)
            ts = base_time + timedelta(days=d, hours=rng.randint(0, 11), minutes=rng.randint(0, 59))
            cat = rng.choice(categories)
            ch = rng.choice(channels)
            add_tx(s, r, amt, ts, "transfer" if cat != "retail_purchase" else "payment", ch, cat, rng.choice(locations), f"Routine {cat.replace('_', ' ')}")

    if not include_suspicious:
        txs.sort(key=lambda x: x["timestamp"])
        return txs

    # 2. Scenario A: Unusually large transfers relative to normal baseline (ACC-001 -> ACC-101 -> ACC-102)
    t_large = base_time + timedelta(days=18, hours=2, minutes=15)
    add_tx("ACC-001", "ACC-101", 845000, t_large, "transfer", "rtgs", "high_value_transfer", "Mumbai", "Large overseas supplier settlement")
    add_tx("ACC-101", "ACC-102", 820000, t_large + timedelta(minutes=22), "transfer", "rtgs", "high_value_transfer", "Singapore", "Immediate onward forwarding")
    add_tx("ACC-102", "ACC-103", 795000, t_large + timedelta(minutes=45), "transfer", "wire", "high_value_transfer", "Dubai", "Cross-border clearing transfer")

    # 3. Scenario B: Rapid successive transactions & fan-out pass-through (ACC-104 -> ACC-201..205)
    t_rapid = base_time + timedelta(days=19, hours=4, minutes=0)
    # Multiple incoming into ACC-104
    for m_i, src in enumerate(["ACC-003", "ACC-004", "ACC-005"]):
        add_tx(src, "ACC-104", 195000 + m_i * 8000, t_rapid + timedelta(minutes=m_i * 5), "transfer", "imps", "incoming_aggregation", "Delhi", "Aggregated project payment")
    # Rapid outgoing burst to 5 accounts within 10 minutes
    for j, dst in enumerate(["ACC-201", "ACC-202", "ACC-203", "ACC-204", "ACC-205"]):
        add_tx("ACC-104", dst, 112000 + j * 1500, t_rapid + timedelta(minutes=18 + j * 2), "transfer", "upi", "rapid_disbursement", "Bengaluru", "Rapid pass-through payout")

    # 4. Scenario C: Transaction splitting just below INR 300,000 threshold (ACC-105 -> ACC-101)
    t_split = base_time + timedelta(days=19, hours=7, minutes=10)
    split_amounts = [289000, 294500, 286000, 291200]
    for s_i, amt in enumerate(split_amounts):
        add_tx("ACC-105", "ACC-101", amt, t_split + timedelta(hours=s_i * 1.5), "transfer", "neft", "split_transfer", "Hyderabad", f"Partial invoice tranche #{s_i + 1}")

    # 5. Scenario D: Circular money movement (ACC-301 -> ACC-302 -> ACC-303 -> ACC-304 -> ACC-301)
    t_cycle = base_time + timedelta(days=20, hours=1, minutes=5)
    add_tx("ACC-301", "ACC-302", 480000, t_cycle, "transfer", "digital_payment", "intercompany_transfer", "Mumbai", "Contract advance leg 1")
    add_tx("ACC-302", "ACC-303", 472000, t_cycle + timedelta(minutes=35), "transfer", "digital_payment", "intercompany_transfer", "Pune", "Brokerage routing leg 2")
    add_tx("ACC-303", "ACC-304", 465000, t_cycle + timedelta(minutes=70), "transfer", "digital_payment", "intercompany_transfer", "Mumbai", "Holding transfer leg 3")
    add_tx("ACC-304", "ACC-301", 458000, t_cycle + timedelta(minutes=105), "transfer", "digital_payment", "intercompany_transfer", "Mumbai", "Return settlement leg 4")

    # 6. Scenario E: Sudden activity spike on quiet personal account ACC-016
    t_spike = base_time + timedelta(days=20, hours=5, minutes=0)
    for k in range(6):
        add_tx("ACC-016", f"ACC-20{(k % 5) + 1}", 64000 + k * 2100, t_spike + timedelta(minutes=k * 12), "transfer", "imps", "burst_activity", "Chennai", "Sudden burst transfer")

    # 7. High-value standalone outlier on ACC-002
    add_tx("ACC-002", "ACC-103", 1250000, base_time + timedelta(days=20, hours=8, minutes=30), "transfer", "rtgs", "high_value_transfer", "Mumbai", "Exceptional single transfer")

    txs.sort(key=lambda x: x["timestamp"])
    return txs


def ensure_accounts_from_transactions(db: Session) -> None:
    """Sync Account table stats purely from actual database transactions."""
    txs = db.query(Transaction).all()
    if not txs:
        return

    stats: dict[str, dict[str, Any]] = {}
    for tx in txs:
        for role_key, acct_no in (("sender", tx.sender_account), ("receiver", tx.receiver_account)):
            if acct_no not in stats:
                stats[acct_no] = {
                    "amounts": [],
                    "incoming": 0.0,
                    "outgoing": 0.0,
                    "tx_count": 0,
                    "max_score": 0.0,
                    "suspicious_count": 0,
                }
            s = stats[acct_no]
            s["amounts"].append(float(tx.amount))
            s["tx_count"] += 1
            if role_key == "sender":
                s["outgoing"] += float(tx.amount)
            else:
                s["incoming"] += float(tx.amount)
            if tx.anomaly_score > s["max_score"]:
                s["max_score"] = float(tx.anomaly_score)
            if tx.is_suspicious:
                s["suspicious_count"] += 1

    import statistics

    for acct_no, s in stats.items():
        avg_amt = statistics.mean(s["amounts"]) if s["amounts"] else 0.0
        std_amt = statistics.pstdev(s["amounts"]) if len(s["amounts"]) > 1 else 0.0
        risk_score = min(100.0, round(s["max_score"] * 100, 1))
        if risk_score >= 80 or s["suspicious_count"] >= 4:
            risk_tier = "critical"
        elif risk_score >= 60 or s["suspicious_count"] >= 2:
            risk_tier = "high"
        elif risk_score >= 35 or s["suspicious_count"] >= 1:
            risk_tier = "medium"
        else:
            risk_tier = "low"

        holder_name, acct_type, inst = SYNTHETIC_ACCOUNTS.get(
            acct_no, (f"Account Holder {acct_no}", "standard", "Synthetic Commercial Bank")
        )
        existing = db.query(Account).filter(Account.account_number == acct_no).first()
        if not existing:
            existing = Account(
                account_number=acct_no,
                holder_name=holder_name,
                account_type=acct_type,
                institution=inst,
            )
            db.add(existing)
        existing.baseline_avg_amount = round(avg_amt, 2)
        existing.baseline_std_amount = round(std_amt, 2)
        existing.total_incoming = round(s["incoming"], 2)
        existing.total_outgoing = round(s["outgoing"], 2)
        existing.tx_count = s["tx_count"]
        existing.risk_score = risk_score
        existing.risk_tier = risk_tier
        existing.is_flagged = s["suspicious_count"] > 0

    db.commit()


def import_transaction_dicts(db: Session, records: list[dict[str, Any]], source_label: str = "synthetic_seed") -> dict[str, int]:
    imported = 0
    duplicates = 0
    existing_ids = {row[0] for row in db.query(Transaction.transaction_id).all()}
    for rec in records:
        tid = rec["transaction_id"]
        if tid in existing_ids:
            duplicates += 1
            continue
        ts_val = rec["timestamp"]
        if isinstance(ts_val, str):
            ts = datetime.fromisoformat(ts_val.replace("Z", "+00:00"))
        else:
            ts = ts_val
        tx = Transaction(
            transaction_id=tid,
            timestamp=ts,
            sender_account=rec["sender_account"],
            receiver_account=rec["receiver_account"],
            amount=float(rec["amount"]),
            currency=rec.get("currency", "INR"),
            transaction_type=rec.get("transaction_type", "transfer"),
            channel=rec.get("channel", "digital_payment"),
            category=rec.get("category", "general"),
            location=rec.get("location", "India"),
            description=rec.get("description", ""),
        )
        db.add(tx)
        existing_ids.add(tid)
        imported += 1
    db.commit()
    ensure_accounts_from_transactions(db)
    record_audit_event(
        db,
        event_type="transactions_imported",
        actor_type="system",
        resource_type="dataset",
        resource_id=source_label,
        details={"imported": imported, "duplicates": duplicates, "total_input": len(records)},
        commit=True,
    )
    return {"imported": imported, "duplicates": duplicates}
