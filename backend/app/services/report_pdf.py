import os
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

NAVY = colors.HexColor("#0F172A")
BLUE = colors.HexColor("#1D4ED8")
SLATE = colors.HexColor("#475569")
LIGHT_BG = colors.HexColor("#F1F5F9")
BORDER = colors.HexColor("#CBD5E1")


def _esc(val: Any) -> str:
    return (
        str(val if val is not None else "N/A")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def generate_investigation_pdf(report_data: dict[str, Any], output_path: str) -> str:
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    doc = SimpleDocTemplate(
        output_path,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=1.8 * cm,
        bottomMargin=1.8 * cm,
        title=report_data.get("title", "FinAgent AI Investigation Report"),
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("FinTitle", parent=styles["Heading1"], fontSize=18, textColor=NAVY, spaceAfter=4)
    sub_style = ParagraphStyle("FinSub", parent=styles["Normal"], fontSize=9.5, textColor=SLATE, spaceAfter=10)
    h2_style = ParagraphStyle("FinH2", parent=styles["Heading2"], fontSize=12, textColor=BLUE, spaceBefore=12, spaceAfter=5)
    body_style = ParagraphStyle("FinBody", parent=styles["Normal"], fontSize=8.8, textColor=NAVY, leading=12, spaceAfter=4)
    small_style = ParagraphStyle("FinSmall", parent=styles["Normal"], fontSize=7.8, textColor=SLATE, leading=10)

    story: list[Any] = []

    meta = report_data.get("identification", {})
    story.append(Paragraph("FinAgent AI — Financial Investigation Report", title_style))
    story.append(Paragraph("Detect. Investigate. Explain. Decide. | Decision-Support Output (Human Authority Retained)", sub_style))
    story.append(HRFlowable(width="100%", thickness=1.2, color=BLUE, spaceAfter=10))

    # 1. Identification
    story.append(Paragraph("1. Investigation Identification", h2_style))
    id_rows = [
        ["Report Code", _esc(report_data.get("report_code")), "Case Code", _esc(meta.get("case_code"))],
        ["Status", _esc(meta.get("status")), "Priority", _esc(str(meta.get("priority", "")).upper())],
        ["Primary Tx", _esc(meta.get("primary_transaction_id")), "Generated At", _esc(meta.get("generated_at"))],
        ["Risk Indicator", f"{meta.get('risk_score', 'N/A')} / 100", "Risk Category", _esc(meta.get("risk_category"))],
    ]
    id_tbl = Table(id_rows, colWidths=[3.2 * cm, 5.5 * cm, 3.2 * cm, 5.5 * cm])
    id_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), LIGHT_BG),
        ("BACKGROUND", (2, 0), (2, -1), LIGHT_BG),
        ("TEXTCOLOR", (0, 0), (-1, -1), NAVY),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
        ("PADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(id_tbl)

    # 2. Executive Summary
    story.append(Paragraph("2. Executive Summary", h2_style))
    story.append(Paragraph(_esc(report_data.get("executive_summary", "")), body_style))

    # 3. Alert Information
    alert = report_data.get("alert_information") or {}
    story.append(Paragraph("3. Alert Information", h2_style))
    if alert:
        story.append(Paragraph(
            f"<b>Alert:</b> {_esc(alert.get('alert_code'))} | <b>Type:</b> {_esc(alert.get('detection_type'))} | "
            f"<b>Severity:</b> {_esc(str(alert.get('severity', '')).upper())} | <b>Anomaly Score:</b> {_esc(alert.get('anomaly_score'))}",
            body_style,
        ))
        story.append(Paragraph(_esc(alert.get("explanation", "")), body_style))
    else:
        story.append(Paragraph("Case created directly by investigator (no source alert attached).", body_style))

    # 4. Suspicious Transaction Details
    story.append(Paragraph("4. Key Transaction Details", h2_style))
    txs = report_data.get("suspicious_transactions") or []
    if txs:
        tx_rows = [["Tx ID", "Timestamp", "Sender", "Receiver", "Amount", "Status"]]
        for tx in txs[:12]:
            tx_rows.append([
                _esc(tx.get("transaction_id")),
                _esc(str(tx.get("timestamp", ""))[:19]),
                _esc(tx.get("sender_account")),
                _esc(tx.get("receiver_account")),
                f"{_esc(tx.get('currency', 'INR'))} {float(tx.get('amount', 0)):,.0f}",
                _esc(tx.get("risk_status")),
            ])
        tx_tbl = Table(tx_rows, colWidths=[2.5 * cm, 3.6 * cm, 2.5 * cm, 2.5 * cm, 3.5 * cm, 2.8 * cm])
        tx_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.3, BORDER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(tx_tbl)
    else:
        story.append(Paragraph("No transactions linked.", body_style))

    # 5. Account Information
    story.append(Paragraph("5. Account Information", h2_style))
    accts = report_data.get("accounts") or []
    if accts:
        a_rows = [["Account", "Holder", "Type", "Incoming", "Outgoing", "Tier"]]
        for a in accts[:10]:
            a_rows.append([
                _esc(a.get("account_number")),
                _esc(str(a.get("holder_name", ""))[:26]),
                _esc(a.get("account_type")),
                f"INR {float(a.get('total_incoming', 0)):,.0f}",
                f"INR {float(a.get('total_outgoing', 0)):,.0f}",
                _esc(a.get("risk_tier")),
            ])
        a_tbl = Table(a_rows, colWidths=[2.3 * cm, 4.9 * cm, 2.1 * cm, 2.9 * cm, 2.9 * cm, 2.3 * cm])
        a_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), BLUE),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.3, BORDER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(a_tbl)

    # 6. Financial Network Analysis
    net = report_data.get("network_analysis") or {}
    story.append(Paragraph("6. Financial Network Analysis", h2_style))
    story.append(Paragraph(
        f"Nodes in subgraph: {_esc(net.get('node_count', 0))} | Edges: {_esc(net.get('edge_count', 0))} | "
        f"Circular patterns detected: {_esc(len(net.get('cycles', [])))}",
        body_style,
    ))
    for cyc in (net.get("cycles") or [])[:4]:
        story.append(Paragraph(f"• Cycle: {' -> '.join(_esc(c) for c in cyc)} -> {_esc(cyc[0])}", small_style))

    # 7. Multi-Agent Investigation Findings
    story.append(Paragraph("7. Multi-Agent Investigation Findings", h2_style))
    for f in (report_data.get("agent_findings") or [])[:12]:
        story.append(Paragraph(f"<b>[{_esc(f.get('agent_name'))}] {_esc(f.get('title'))}:</b> {_esc(f.get('summary'))}", body_style))

    # 8. Evidence Collected
    story.append(Paragraph("8. Evidence Collected", h2_style))
    ev_list = report_data.get("evidence") or []
    if ev_list:
        ev_rows = [["Evidence ID", "Type", "Status", "Source Ref", "Tx Refs"]]
        for ev in ev_list[:15]:
            ev_rows.append([
                _esc(ev.get("evidence_code")),
                _esc(ev.get("evidence_type")),
                _esc(ev.get("verification_status")),
                _esc(str(ev.get("source_reference", ""))[:26]),
                _esc(", ".join((ev.get("source_transaction_ids") or [])[:3])),
            ])
        ev_tbl = Table(ev_rows, colWidths=[2.7 * cm, 3.2 * cm, 2.8 * cm, 4.7 * cm, 4.0 * cm])
        ev_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.1),
            ("GRID", (0, 0), (-1, -1), 0.3, BORDER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(ev_tbl)

    # 9. Compliance Rule Results
    story.append(Paragraph("9. Configurable Investigation Rules (Demonstration Rules)", h2_style))
    story.append(Paragraph("<i>Note: All rules below are configurable demonstration investigation rules, not official regulatory determinations.</i>", small_style))
    for r in (report_data.get("compliance_results") or []):
        flag = "TRIGGERED" if r.get("triggered") else "Not Triggered"
        story.append(Paragraph(f"• <b>{_esc(r.get('rule_code'))}</b> ({_esc(r.get('rule_name'))}) — <b>{flag}</b>: {_esc(r.get('explanation'))}", small_style))

    # 10. Risk Assessment
    risk = report_data.get("risk_assessment") or {}
    story.append(Paragraph("10. Explainable Risk Assessment", h2_style))
    story.append(Paragraph(
        f"<b>Risk Indicator Score:</b> {_esc(risk.get('risk_score', 'N/A'))}/100 ({_esc(risk.get('priority_category', 'N/A'))}). "
        f"{_esc(risk.get('scoring_methodology', ''))}",
        body_style,
    ))
    story.append(Paragraph(_esc(risk.get("explanation", "")), body_style))

    # 11. Uncertainty & Limitations
    story.append(Paragraph("11. Uncertainty, Missing Evidence & Limitations", h2_style))
    for item in (report_data.get("limitations") or []):
        story.append(Paragraph(f"• {_esc(item)}", small_style))

    # 12. Recommended Next Steps
    story.append(Paragraph("12. Recommended Next Steps", h2_style))
    for step in (report_data.get("recommended_next_steps") or []):
        story.append(Paragraph(f"• {_esc(step)}", small_style))

    # 13. Human Decisions
    story.append(Paragraph("13. Human Investigator Decision Log", h2_style))
    decs = report_data.get("human_decisions") or []
    if decs:
        for d in decs:
            story.append(Paragraph(
                f"• <b>{_esc(str(d.get('decision', '')).upper())}</b> ({_esc(d.get('previous_status'))} -> {_esc(d.get('new_status'))}) "
                f"at {_esc(str(d.get('decided_at', ''))[:19])}: {_esc(d.get('comments'))}",
                small_style,
            ))
    else:
        story.append(Paragraph("Awaiting authorized human investigator review and final decision.", small_style))

    # 14. Audit Trail
    story.append(Paragraph("14. Audit Trail Summary", h2_style))
    for a in (report_data.get("audit_trail") or [])[:12]:
        story.append(Paragraph(
            f"• [{_esc(str(a.get('created_at', ''))[:19])}] {_esc(a.get('event_type'))} by {_esc(a.get('actor_email'))} ({_esc(a.get('event_code'))})",
            small_style,
        ))

    story.append(Spacer(1, 10))
    story.append(HRFlowable(width="100%", thickness=0.6, color=BORDER))
    story.append(Paragraph("Generated by FinAgent AI. Synthetic demonstration dataset. No anomaly constitutes confirmed fraud without human adjudication.", small_style))

    doc.build(story)
    return output_path
