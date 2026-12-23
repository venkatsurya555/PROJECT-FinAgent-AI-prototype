/**
 * Zero-dependency pure TypeScript PDF 1.4 generator for static client-side exports.
 * Produces valid multi-page %PDF-1.4 documents with clean Deep Teal headers and wrapped text.
 */

function escapePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '₹') return 'INR '
      if (ch === '→') return '->'
      if (ch === '•') return '-'
      if (ch === '—' || ch === '–') return '-'
      if (ch === '“' || ch === '”') return '"'
      if (ch === '‘' || ch === '’') return "'"
      return ' '
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function wrapLine(text: string, maxChars = 92): string[] {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']
  const lines: string[] = []
  let current = ''
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= maxChars) {
      current = (current + ' ' + w).trim()
    } else {
      if (current) lines.push(current)
      current = w.length > maxChars ? w.slice(0, maxChars) : w
    }
  }
  if (current) lines.push(current)
  return lines
}

interface PdfLine {
  text: string
  font: 'F1' | 'F2'
  size: number
  color: [number, number, number]
  gap?: number
}

export function buildInvestigationPdfBlob(report: Record<string, any>): Blob {
  const lines: PdfLine[] = []
  const teal: [number, number, number] = [0.09, 0.39, 0.37]
  const dark: [number, number, number] = [0.09, 0.16, 0.15]
  const muted: [number, number, number] = [0.35, 0.42, 0.41]
  const coral: [number, number, number] = [0.85, 0.30, 0.17]

  const addHeading = (t: string) => {
    lines.push({ text: '', font: 'F1', size: 6, color: dark, gap: 4 })
    lines.push({ text: t, font: 'F2', size: 12, color: teal, gap: 4 })
  }
  const addBody = (t: string, color = dark, size = 9.2, maxChars = 94) => {
    for (const ln of wrapLine(t, maxChars)) {
      lines.push({ text: ln, font: 'F1', size, color, gap: 3 })
    }
  }

  const meta = report.identification || {}
  lines.push({ text: 'FinAgent AI - Financial Investigation Report', font: 'F2', size: 17, color: teal, gap: 4 })
  lines.push({
    text: 'Detect. Investigate. Explain. Decide.  |  Static Decision-Support Export (Human Authority Retained)',
    font: 'F1',
    size: 8.5,
    color: muted,
    gap: 8,
  })

  addHeading('1. Investigation Identification')
  addBody(`Report Code: ${report.report_code || 'N/A'}   |   Case Code: ${meta.case_code || 'N/A'}`)
  addBody(`Title: ${meta.title || 'N/A'}`)
  addBody(`Status: ${meta.status || 'N/A'}   |   Priority: ${String(meta.priority || '').toUpperCase()}`)
  addBody(`Primary Tx: ${meta.primary_transaction_id || 'N/A'}   |   Accounts: ${(meta.primary_accounts || []).join(', ') || 'N/A'}`)
  addBody(`Risk Indicator Score: ${meta.risk_score ?? 'N/A'} / 100 (${meta.risk_category || 'Pending'})   |   Generated: ${String(meta.generated_at || '').slice(0, 19)}`)

  addHeading('2. Executive Summary')
  addBody(report.executive_summary || 'Pending analysis.')

  addHeading('3. Alert Information')
  const alert = report.alert_information
  if (alert) {
    addBody(`Alert: ${alert.alert_code}  |  Type: ${alert.detection_type}  |  Severity: ${String(alert.severity).toUpperCase()}  |  Score: ${alert.anomaly_score}`)
    addBody(alert.explanation || '')
  } else {
    addBody('Case created directly without an attached alert record.')
  }

  addHeading('4. Key Transaction Details')
  for (const tx of (report.suspicious_transactions || []).slice(0, 12)) {
    addBody(
      `- ${tx.transaction_id} | ${String(tx.timestamp).slice(0, 19)} | ${tx.sender_account} -> ${tx.receiver_account} | ${tx.currency} ${Number(tx.amount).toLocaleString('en-IN')} | ${tx.risk_status}`,
      dark,
      8.3,
      104
    )
  }

  addHeading('5. Financial Network Analysis')
  const net = report.network_analysis || {}
  addBody(`Subgraph Nodes: ${net.node_count ?? 0}   |   Directed Edges: ${net.edge_count ?? 0}   |   Cycles Detected: ${(net.cycles || []).length}`)
  for (const cyc of (net.cycles || []).slice(0, 4)) {
    addBody(`- Cycle: ${cyc.join(' -> ')} -> ${cyc[0]}`, coral, 8.5, 100)
  }

  addHeading('6. Multi-Agent Investigation Findings')
  for (const f of (report.agent_findings || []).slice(0, 10)) {
    addBody(`[${f.agent_name}] ${f.title}: ${f.summary}`, dark, 8.5, 100)
  }

  addHeading('7. Evidence Collected')
  for (const ev of (report.evidence || []).slice(0, 14)) {
    addBody(
      `- ${ev.evidence_code} [${ev.verification_status}] (${ev.evidence_type}) ${ev.title} | Refs: ${(ev.source_transaction_ids || []).slice(0, 4).join(', ')}`,
      dark,
      8.1,
      106
    )
  }

  addHeading('8. Configurable Investigation Rules (Demonstration Rules Only)')
  addBody('Note: All rules below are configurable demonstration rules, NOT official statutory determinations.', muted, 8)
  for (const r of report.compliance_results || []) {
    addBody(`- ${r.rule_code}: ${r.triggered ? 'TRIGGERED' : 'Clear'} - ${r.explanation}`, r.triggered ? coral : dark, 8.3, 102)
  }

  addHeading('9. Explainable Risk Assessment')
  const risk = report.risk_assessment
  if (risk) {
    addBody(`Score: ${risk.risk_score}/100 (${risk.priority_category}) - ${risk.scoring_methodology}`)
    addBody(risk.explanation || '')
  } else {
    addBody('Risk assessment not yet generated.')
  }

  addHeading('10. Uncertainty & Limitations')
  for (const item of report.limitations || []) {
    addBody(`- ${item}`, muted, 8.2, 102)
  }

  addHeading('11. Recommended Next Steps')
  for (const step of report.recommended_next_steps || []) {
    addBody(`- ${step}`, dark, 8.3, 102)
  }

  addHeading('12. Human Investigator Decisions')
  const decs = report.human_decisions || []
  if (decs.length === 0) {
    addBody('Awaiting authorized human investigator review and final decision.', muted, 8.4)
  } else {
    for (const d of decs) {
      addBody(`- ${String(d.decision).toUpperCase()} (${d.previous_status} -> ${d.new_status}): ${d.comments}`, dark, 8.3, 102)
    }
  }

  // Paginate lines onto A4 pages (595 x 842 pt)
  const pageHeight = 842
  const topY = 795
  const bottomY = 48
  const pages: string[] = []
  let y = topY
  let cmds: string[] = []

  const flushPage = () => {
    cmds.push('BT')
    cmds.push('/F1 7.5 Tf')
    cmds.push('0.45 0.50 0.49 rg')
    cmds.push(`46 28 Td (FinAgent AI Static Investigation Export  |  Page ${pages.length + 1}) Tj`)
    cmds.push('ET')
    pages.push(cmds.join('\n'))
    cmds = []
    y = topY
  }

  for (const ln of lines) {
    const step = ln.size + (ln.gap ?? 3)
    if (y - step < bottomY) {
      flushPage()
    }
    if (ln.text) {
      cmds.push('BT')
      cmds.push(`/${ln.font} ${ln.size} Tf`)
      cmds.push(`${ln.color[0].toFixed(3)} ${ln.color[1].toFixed(3)} ${ln.color[2].toFixed(3)} rg`)
      cmds.push(`46 ${y.toFixed(1)} Td (${escapePdfText(ln.text)}) Tj`)
      cmds.push('ET')
    }
    y -= step
  }
  if (cmds.length > 0) flushPage()

  // Assemble valid PDF 1.4 binary object table
  const objects: string[] = []
  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj')
  objects.push('PLACEHOLDER_PAGES')
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj')
  objects.push('4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj')

  const pageIds: number[] = []
  let nextId = 5
  for (const stream of pages) {
    const contentId = nextId++
    const pageId = nextId++
    pageIds.push(pageId)
    objects.push(`${contentId} 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`)
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >> endobj`
    )
  }
  objects[1] = `2 0 obj << /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >> endobj`

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(pdf.length)
    pdf += obj + '\n'
  }
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`

  return new Blob([pdf], { type: 'application/pdf' })
}
