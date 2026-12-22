import csv
import io
import math
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import asc, desc, or_
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, require_roles
from app.db.session import get_db
from app.models import ImportBatch, Transaction, User
from app.schemas import TransactionOut, TransactionPage
from app.services.csv_ingestion import ingest_csv_upload
from app.services.seed import generate_synthetic_transactions

router = APIRouter(prefix="/api/transactions", tags=["Transactions"])


@router.post("/upload")
async def upload_transactions_csv(
    file: UploadFile = File(...),
    preview_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Financial Investigator")),
):
    content = await file.read()
    try:
        return ingest_csv_upload(db, content, file.filename or "upload.csv", current_user, preview_only=preview_only)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/sample-csv")
def download_sample_csv(variant: str = Query(default="suspicious", pattern="^(suspicious|clean)$")):
    records = generate_synthetic_transactions(seed=42 if variant == "suspicious" else 77, include_suspicious=(variant == "suspicious"))
    buf = io.StringIO()
    cols = ["transaction_id", "timestamp", "sender_account", "receiver_account", "amount", "currency", "transaction_type", "channel", "category", "location", "description"]
    writer = csv.DictWriter(buf, fieldnames=cols)
    writer.writeheader()
    for r in records:
        writer.writerow({c: r.get(c, "") for c in cols})
    buf.seek(0)
    filename = f"finagent_sample_{variant}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/batches")
def list_import_batches(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    batches = db.query(ImportBatch).order_by(ImportBatch.created_at.desc()).limit(25).all()
    return [
        {
            "batch_code": b.batch_code,
            "filename": b.filename,
            "total_rows": b.total_rows,
            "imported_rows": b.imported_rows,
            "duplicate_rows": b.duplicate_rows,
            "invalid_rows": b.invalid_rows,
            "created_at": b.created_at.isoformat(),
        }
        for b in batches
    ]


@router.get("", response_model=TransactionPage)
def list_transactions(
    search: Optional[str] = Query(default=None),
    account: Optional[str] = Query(default=None),
    tx_type: Optional[str] = Query(default=None),
    risk_status: Optional[str] = Query(default=None),
    min_amount: Optional[float] = Query(default=None),
    max_amount: Optional[float] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    sort_by: str = Query(default="timestamp"),
    sort_dir: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=5, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Transaction)
    if search:
        s = f"%{search.strip()}%"
        q = q.filter(or_(
            Transaction.transaction_id.ilike(s),
            Transaction.sender_account.ilike(s),
            Transaction.receiver_account.ilike(s),
            Transaction.description.ilike(s),
        ))
    if account:
        a = account.strip().upper()
        q = q.filter(or_(Transaction.sender_account == a, Transaction.receiver_account == a))
    if tx_type and tx_type != "all":
        q = q.filter(Transaction.transaction_type == tx_type)
    if risk_status and risk_status != "all":
        if risk_status == "suspicious":
            q = q.filter(Transaction.is_suspicious == True)
        else:
            q = q.filter(Transaction.risk_status == risk_status)
    if min_amount is not None:
        q = q.filter(Transaction.amount >= min_amount)
    if max_amount is not None:
        q = q.filter(Transaction.amount <= max_amount)
    if start_date:
        try:
            q = q.filter(Transaction.timestamp >= datetime.fromisoformat(start_date.replace("Z", "+00:00")))
        except ValueError:
            pass
    if end_date:
        try:
            q = q.filter(Transaction.timestamp <= datetime.fromisoformat(end_date.replace("Z", "+00:00")))
        except ValueError:
            pass

    sort_col_map = {
        "timestamp": Transaction.timestamp,
        "amount": Transaction.amount,
        "anomaly_score": Transaction.anomaly_score,
        "transaction_id": Transaction.transaction_id,
    }
    col = sort_col_map.get(sort_by, Transaction.timestamp)
    order_fn = asc if sort_dir.lower() == "asc" else desc

    total = q.count()
    items = q.order_by(order_fn(col)).offset((page - 1) * page_size).limit(page_size).all()
    return TransactionPage(
        items=[TransactionOut.model_validate(x) for x in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=max(1, math.ceil(total / page_size)),
    )


@router.get("/{tx_id}", response_model=TransactionOut)
def get_transaction(tx_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    tx = db.query(Transaction).filter(Transaction.transaction_id == tx_id).first()
    if not tx and tx_id.isdigit():
        tx = db.query(Transaction).filter(Transaction.id == int(tx_id)).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction '{tx_id}' not found.")
    return TransactionOut.model_validate(tx)
