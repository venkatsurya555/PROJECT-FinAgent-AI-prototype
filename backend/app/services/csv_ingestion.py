import io
import uuid
from datetime import datetime, timezone
from typing import Any

import pandas as pd
from sqlalchemy.orm import Session

from app.models import ImportBatch, Transaction, User
from app.services.audit import record_audit_event
from app.services.seed import ensure_accounts_from_transactions

REQUIRED_COLUMNS = [
    "transaction_id",
    "timestamp",
    "sender_account",
    "receiver_account",
    "amount",
]
OPTIONAL_COLUMNS = ["currency", "transaction_type", "channel", "category", "location", "description"]


def _normalize_col(name: str) -> str:
    return str(name).strip().lower().replace(" ", "_").replace("-", "_")


def parse_and_validate_csv(
    content: bytes,
    filename: str,
    existing_tx_ids: set[str],
    preview_limit: int = 25,
) -> dict[str, Any]:
    if not filename.lower().endswith(".csv"):
        raise ValueError("Invalid file format. Only .csv files are supported.")
    if not content:
        raise ValueError("Uploaded CSV file is empty.")

    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as exc:
        raise ValueError(f"Could not parse CSV file: {exc}")

    if df.empty:
        raise ValueError("CSV file contains headers but no transaction rows.")

    col_map = {col: _normalize_col(col) for col in df.columns}
    df = df.rename(columns=col_map)

    missing_cols = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing required column(s): {', '.join(missing_cols)}")

    valid_records: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    seen_in_file: set[str] = set()
    duplicates = 0

    for idx, row in df.iterrows():
        row_num = int(idx) + 2  # header is line 1
        row_errs: list[str] = []

        tx_id = str(row.get("transaction_id", "")).strip()
        if not tx_id or tx_id.lower() in ("nan", "none"):
            row_errs.append("Missing transaction_id")
        elif tx_id in existing_tx_ids or tx_id in seen_in_file:
            duplicates += 1
            errors.append({"row": row_num, "transaction_id": tx_id, "error": "Duplicate transaction_id skipped", "type": "duplicate"})
            continue

        sender = str(row.get("sender_account", "")).strip()
        receiver = str(row.get("receiver_account", "")).strip()
        if not sender or sender.lower() in ("nan", "none"):
            row_errs.append("Missing sender_account")
        if not receiver or receiver.lower() in ("nan", "none"):
            row_errs.append("Missing receiver_account")
        if sender and receiver and sender == receiver:
            row_errs.append("sender_account and receiver_account cannot be identical")

        raw_amt = row.get("amount")
        amount = None
        try:
            clean_amt = str(raw_amt).replace(",", "").strip()
            amount = float(clean_amt)
            if pd.isna(amount) or amount <= 0:
                row_errs.append("Amount must be a positive number")
        except (ValueError, TypeError):
            row_errs.append(f"Invalid amount '{raw_amt}'")

        raw_ts = row.get("timestamp")
        ts = None
        try:
            parsed = pd.to_datetime(raw_ts, utc=True)
            if pd.isna(parsed):
                row_errs.append(f"Invalid timestamp '{raw_ts}'")
            else:
                ts = parsed.to_pydatetime()
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=timezone.utc)
        except Exception:
            row_errs.append(f"Invalid timestamp '{raw_ts}'")

        if row_errs:
            errors.append({"row": row_num, "transaction_id": tx_id or "N/A", "error": "; ".join(row_errs), "type": "validation"})
            continue

        def safe_str(col: str, default: str) -> str:
            val = row.get(col)
            if val is None or (isinstance(val, float) and pd.isna(val)):
                return default
            s = str(val).strip()
            return default if not s or s.lower() == "nan" else s

        seen_in_file.add(tx_id)
        valid_records.append({
            "transaction_id": tx_id,
            "timestamp": ts,
            "sender_account": sender,
            "receiver_account": receiver,
            "amount": round(float(amount), 2),
            "currency": safe_str("currency", "INR").upper()[:10],
            "transaction_type": safe_str("transaction_type", "transfer").lower(),
            "channel": safe_str("channel", "digital_payment").lower(),
            "category": safe_str("category", "general").lower(),
            "location": safe_str("location", "Unspecified"),
            "description": safe_str("description", "Imported CSV transaction"),
        })

    preview = [
        {**r, "timestamp": r["timestamp"].isoformat().replace("+00:00", "Z")}
        for r in valid_records[:preview_limit]
    ]
    return {
        "filename": filename,
        "columns_detected": list(df.columns),
        "total_rows": int(len(df)),
        "valid_rows": len(valid_records),
        "duplicate_rows": duplicates,
        "invalid_rows": sum(1 for e in errors if e.get("type") == "validation"),
        "preview": preview,
        "errors": errors[:50],
        "records": valid_records,
    }


def ingest_csv_upload(
    db: Session,
    content: bytes,
    filename: str,
    user: User,
    preview_only: bool = False,
) -> dict[str, Any]:
    existing_ids = {row[0] for row in db.query(Transaction.transaction_id).all()}
    result = parse_and_validate_csv(content, filename, existing_ids)
    records = result.pop("records")

    if preview_only:
        result["imported_rows"] = 0
        result["preview_only"] = True
        return result

    batch = ImportBatch(
        batch_code=f"BATCH-{uuid.uuid4().hex[:8].upper()}",
        filename=filename,
        uploaded_by_id=user.id,
        total_rows=result["total_rows"],
        imported_rows=len(records),
        duplicate_rows=result["duplicate_rows"],
        invalid_rows=result["invalid_rows"],
        error_details=result["errors"],
    )
    db.add(batch)
    db.flush()

    for rec in records:
        db.add(Transaction(import_batch_id=batch.id, **rec))

    db.commit()
    ensure_accounts_from_transactions(db)

    record_audit_event(
        db,
        event_type="csv_uploaded",
        actor_id=user.id,
        actor_email=user.email,
        resource_type="import_batch",
        resource_id=batch.batch_code,
        details={
            "filename": filename,
            "total_rows": result["total_rows"],
            "imported_rows": len(records),
            "duplicate_rows": result["duplicate_rows"],
            "invalid_rows": result["invalid_rows"],
        },
        commit=True,
    )

    result["batch_code"] = batch.batch_code
    result["imported_rows"] = len(records)
    result["preview_only"] = False
    return result
