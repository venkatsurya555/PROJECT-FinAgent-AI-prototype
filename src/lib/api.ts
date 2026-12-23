import { ROLE_PERMISSIONS } from '../data/staticDataset'
import {
  buildGraph,
  buildInvestigationPdfBlob,
  buildReportPayload,
  connectedComponentsCount,
  evaluateComplianceRules,
  findCycles,
  getActiveUser,
  loadStore,
  nextId,
  nowIso,
  parseCsvText,
  pushAudit,
  runDetectionInternal,
  runMultiAgentInvestigation,
  saveStore,
  shortHex,
  toPublicUser,
} from './staticEngine'

export interface UserProfile {
  id: number
  email: string
  full_name: string
  role_name: string
  permissions: string[]
  department: string
  is_active: boolean
  created_at: string
}

function httpError(status: number, detail: string) {
  const err: any = new Error(detail)
  err.response = { status, data: { detail } }
  return err
}

function requireAuthRole(allowed: string[], store: ReturnType<typeof loadStore>) {
  const user = getActiveUser(store)
  if (!allowed.includes(user.role_name)) {
    throw httpError(403, `Role '${user.role_name}' is not authorized for this action. Required: ${allowed.join(', ')}.`)
  }
  return user
}

function serializeInvestigationSummary(store: ReturnType<typeof loadStore>, inv: any) {
  const assigned = store.users.find((u) => u.id === inv.assigned_to_id)
  const creator = store.users.find((u) => u.id === inv.created_by_id)
  return {
    ...inv,
    assigned_to: assigned ? { id: assigned.id, full_name: assigned.full_name, email: assigned.email } : null,
    created_by: creator ? { id: creator.id, full_name: creator.full_name, email: creator.email } : null,
  }
}

function getInvestigationDetail(store: ReturnType<typeof loadStore>, invId: number) {
  const inv = store.investigations.find((i) => i.id === invId)
  if (!inv) throw httpError(404, 'Investigation not found.')
  const alert = inv.alert_id ? store.alerts.find((a) => a.id === inv.alert_id) : null
  const risk = store.risk_assessments.filter((r) => r.investigation_id === invId).slice(-1)[0] || null
  return {
    investigation: serializeInvestigationSummary(store, inv),
    alert: alert || null,
    agent_executions: store.agent_executions.filter((e) => e.investigation_id === invId).sort((a, b) => a.execution_stage - b.execution_stage),
    agent_findings: store.agent_findings.filter((f) => f.investigation_id === invId),
    evidence: store.evidence.filter((e) => e.investigation_id === invId),
    risk_assessment: risk,
    compliance_results: store.rule_history.filter((r) => r.investigation_id === invId),
    reports: store.reports
      .filter((r) => r.investigation_id === invId)
      .sort((a, b) => b.version - a.version)
      .map((r) => ({ id: r.id, report_code: r.report_code, version: r.version, title: r.title, generated_at: r.generated_at, has_pdf: true })),
    decisions: store.decisions.filter((d) => d.investigation_id === invId),
  }
}

function parseUrl(rawUrl: string, extraParams?: Record<string, any>) {
  const [path, qs] = rawUrl.split('?')
  const params: Record<string, any> = {}
  if (qs) {
    new URLSearchParams(qs).forEach((v, k) => {
      params[k] = v
    })
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      if (v !== undefined && v !== null && v !== '') params[k] = v
    }
  }
  return { path, params }
}

/**
 * Pure client-side static API adapter for Vercel deployment.
 * All data lives in static synthetic JSON + localStorage persistence.
 */
export const api = {
  async get<T = any>(rawUrl: string, config?: { params?: Record<string, any>; responseType?: string }): Promise<{ data: T }> {
    const store = loadStore()
    const { path, params } = parseUrl(rawUrl, config?.params)

    // Auth
    if (path === '/api/auth/me') {
      const token = localStorage.getItem('finagent_token')
      if (!token) throw httpError(401, 'Not authenticated')
      return { data: toPublicUser(getActiveUser(store)) as T }
    }
    if (path === '/api/auth/users') {
      return { data: store.users.map(toPublicUser) as T }
    }

    // Dashboard
    if (path === '/api/dashboard') {
      let txs = [...store.transactions]
      if (params.start_date) txs = txs.filter((t) => Date.parse(t.timestamp) >= Date.parse(params.start_date))
      if (params.end_date) txs = txs.filter((t) => Date.parse(t.timestamp) <= Date.parse(params.end_date))
      txs.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))

      const suspiciousTx = txs.filter((t) => t.is_suspicious).length
      const normalTx = txs.length - suspiciousTx
      const activeInv = store.investigations.filter((i) => ['New', 'Investigating', 'Awaiting Review', 'Escalated'].includes(i.status)).length
      const completedInv = store.investigations.filter((i) => ['Approved', 'Rejected', 'Closed'].includes(i.status)).length
      const highAlerts = store.alerts.filter((a) => ['high', 'critical'].includes(a.severity)).length

      const daily = new Map<string, { date: string; volume: number; normal: number; suspicious: number; count: number }>()
      const cats = new Map<string, { category: string; count: number; amount: number }>()
      const riskDist: Record<string, number> = { normal: 0, low: 0, medium: 0, high: 0, critical: 0 }

      for (const t of txs) {
        const d = t.timestamp.slice(0, 10)
        if (!daily.has(d)) daily.set(d, { date: d, volume: 0, normal: 0, suspicious: 0, count: 0 })
        const dr = daily.get(d)!
        dr.volume = Math.round((dr.volume + t.amount) * 100) / 100
        dr.count++
        if (t.is_suspicious) dr.suspicious++
        else dr.normal++

        const cKey = (t.category || 'general').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase())
        if (!cats.has(cKey)) cats.set(cKey, { category: cKey, count: 0, amount: 0 })
        const cr = cats.get(cKey)!
        cr.count++
        cr.amount = Math.round((cr.amount + t.amount) * 100) / 100

        riskDist[t.risk_status in riskDist ? t.risk_status : 'normal']++
      }

      const invStatus = new Map<string, number>()
      const invCodeMap = new Map<number, string>()
      for (const inv of store.investigations) {
        invStatus.set(inv.status, (invStatus.get(inv.status) ?? 0) + 1)
        invCodeMap.set(inv.id, inv.case_code)
      }

      return {
        data: {
          summary: {
            total_transactions: txs.length,
            suspicious_transactions: suspiciousTx,
            normal_transactions: normalTx,
            active_investigations: activeInv,
            high_priority_alerts: highAlerts,
            accounts_under_investigation: store.accounts.filter((a) => a.is_flagged).length,
            completed_investigations: completedInv,
            total_volume: Math.round(txs.reduce((s, t) => s + t.amount, 0) * 100) / 100,
          },
          charts: {
            volume_over_time: Array.from(daily.values()).sort((a, b) => a.date.localeCompare(b.date)),
            suspicious_vs_normal: [
              { name: 'Normal', value: normalTx },
              { name: 'Suspicious', value: suspiciousTx },
            ],
            risk_distribution: Object.entries(riskDist).map(([level, count]) => ({ level: level.charAt(0).toUpperCase() + level.slice(1), count })),
            categories: Array.from(cats.values()).sort((a, b) => b.count - a.count).slice(0, 8),
            investigation_statuses: Array.from(invStatus.entries()).map(([status, count]) => ({ status, count })),
          },
          recent_alerts: store.alerts.slice(0, 6),
          active_investigations: [...store.investigations].reverse().slice(0, 6),
          latest_agent_activities: [...store.agent_executions]
            .reverse()
            .slice(0, 10)
            .map((e) => ({ ...e, case_code: invCodeMap.get(e.investigation_id) || `CASE-${e.investigation_id}` })),
          high_priority_accounts: store.accounts.slice(0, 6),
          recent_reports: store.reports.slice(0, 6).map((r) => ({ ...r, case_code: invCodeMap.get(r.investigation_id) || '' })),
        } as T,
      }
    }

    // Transactions
    if (path === '/api/transactions') {
      let rows = [...store.transactions]
      if (params.search) {
        const s = String(params.search).toLowerCase()
        rows = rows.filter(
          (t) =>
            t.transaction_id.toLowerCase().includes(s) ||
            t.sender_account.toLowerCase().includes(s) ||
            t.receiver_account.toLowerCase().includes(s) ||
            t.description.toLowerCase().includes(s)
        )
      }
      if (params.account) {
        const a = String(params.account).toUpperCase()
        rows = rows.filter((t) => t.sender_account === a || t.receiver_account === a)
      }
      if (params.tx_type && params.tx_type !== 'all') rows = rows.filter((t) => t.transaction_type === params.tx_type)
      if (params.risk_status && params.risk_status !== 'all') {
        rows = params.risk_status === 'suspicious' ? rows.filter((t) => t.is_suspicious) : rows.filter((t) => t.risk_status === params.risk_status)
      }
      if (params.min_amount !== undefined) rows = rows.filter((t) => t.amount >= Number(params.min_amount))

      const sortBy = params.sort_by || 'timestamp'
      const dir = String(params.sort_dir || 'desc').toLowerCase() === 'asc' ? 1 : -1
      rows.sort((a: any, b: any) => {
        if (sortBy === 'timestamp') return (Date.parse(a.timestamp) - Date.parse(b.timestamp)) * dir
        if (sortBy === 'amount' || sortBy === 'anomaly_score') return (Number(a[sortBy]) - Number(b[sortBy])) * dir
        return String(a[sortBy]).localeCompare(String(b[sortBy])) * dir
      })

      const page = Number(params.page || 1)
      const pageSize = Number(params.page_size || 20)
      const start = (page - 1) * pageSize
      return {
        data: {
          items: rows.slice(start, start + pageSize),
          total: rows.length,
          page,
          page_size: pageSize,
          total_pages: Math.max(1, Math.ceil(rows.length / pageSize)),
        } as T,
      }
    }

    // Alerts
    if (path === '/api/alerts') {
      let list = [...store.alerts]
      if (params.severity && params.severity !== 'all') list = list.filter((a) => a.severity === params.severity)
      if (params.status && params.status !== 'all') list = list.filter((a) => a.status === params.status)
      if (params.search) {
        const s = String(params.search).toLowerCase()
        list = list.filter((a) => a.alert_code.toLowerCase().includes(s) || a.transaction_id.toLowerCase().includes(s) || a.detection_type.toLowerCase().includes(s))
      }
      return { data: list as T }
    }

    // Investigations
    if (path === '/api/investigations') {
      let list = [...store.investigations].reverse()
      if (params.status && params.status !== 'all') list = list.filter((i) => i.status === params.status)
      if (params.priority && params.priority !== 'all') list = list.filter((i) => i.priority === params.priority)
      return { data: list.map((i) => serializeInvestigationSummary(store, i)) as T }
    }

    const pdfMatch = path.match(/^\/api\/investigations\/(\d+)\/report\/pdf$/)
    if (pdfMatch) {
      const invId = Number(pdfMatch[1])
      const inv = store.investigations.find((i) => i.id === invId)
      if (!inv) throw httpError(404, 'Investigation not found.')
      let rpt = store.reports.filter((r) => r.investigation_id === invId).sort((a, b) => b.version - a.version)[0]
      if (!rpt) {
        rpt = buildReportPayload(store, inv)
        saveStore(store)
      }
      const blob = buildInvestigationPdfBlob(rpt.report_json)
      return { data: blob as T }
    }

    const invDetailMatch = path.match(/^\/api\/investigations\/(\d+)$/)
    if (invDetailMatch) {
      return { data: getInvestigationDetail(store, Number(invDetailMatch[1])) as T }
    }

    // Agents status
    if (path === '/api/agents/status') {
      const defs = [
        ['Detection Agent', 1, 'Analyzes anomalies and explains alert signals'],
        ['Evidence Agent', 2, 'Collects traceable transactions & account histories'],
        ['Relationship Agent', 3, 'Maps graph connections & circular flows'],
        ['Compliance Agent', 4, 'Evaluates configurable demonstration rules'],
        ['Risk Analysis Agent', 5, 'Computes explainable risk indicators & evidence gaps'],
        ['Report Agent', 6, 'Synthesizes executive findings & recommended actions'],
      ] as const
      return {
        data: {
          llm_provider: 'static_demo',
          llm_enabled: false,
          orchestrator: 'Static Client-Side 6-Agent Pipeline (Vercel)',
          agents: defs.map(([name, stage, responsibility]) => {
            const runs = store.agent_executions.filter((e) => e.agent_name === name)
            const latest = runs[runs.length - 1]
            return {
              agent_name: name,
              stage,
              responsibility,
              total_runs: runs.length,
              latest_status: latest?.status || 'idle',
              latest_duration_ms: latest?.duration_ms || 0,
              latest_mode: latest?.mode || 'static_deterministic',
              last_run_at: latest?.completed_at || null,
            }
          }),
        } as T,
      }
    }

    // Network
    if (path === '/api/network/accounts') {
      return { data: store.accounts as T }
    }

    const netAcctMatch = path.match(/^\/api\/network\/accounts\/(.+)$/)
    if (netAcctMatch) {
      const accountId = decodeURIComponent(netAcctMatch[1]).toUpperCase()
      const minAmount = params.min_amount !== undefined ? Number(params.min_amount) : undefined
      const depth = Math.min(4, Math.max(1, Number(params.depth || 2)))
      const { nodes, adj, inAdj } = buildGraph(store.transactions, minAmount)
      if (!nodes.has(accountId)) {
        return { data: { center_account: accountId, found: false, nodes: [], edges: [], stats: { connected_components: connectedComponentsCount(nodes, adj, inAdj), cycles_involving_account: [] }, recent_transactions: [] } as T }
      }
      const subNodes = new Set([accountId])
      let frontier = new Set([accountId])
      for (let d = 0; d < depth; d++) {
        const nxt = new Set<string>()
        for (const n of frontier) {
          if (adj.has(n)) for (const x of adj.get(n)!.keys()) nxt.add(x)
          if (inAdj.has(n)) for (const x of inAdj.get(n)!) nxt.add(x)
        }
        frontier = new Set(Array.from(nxt).filter((x) => !subNodes.has(x)))
        for (const x of frontier) subNodes.add(x)
      }
      const cycles = findCycles(adj, 6, 20, new Set([accountId]))
      const cycleNodes = new Set(cycles.flat())
      const acctMap = new Map(store.accounts.map((a) => [a.account_number, a]))
      const nOut = Array.from(subNodes).map((id) => {
        const a = acctMap.get(id)
        const inDeg = inAdj.get(id)?.size ?? 0
        const outDeg = adj.get(id)?.size ?? 0
        return {
          id,
          label: id,
          holder_name: a?.holder_name || id,
          account_type: a?.account_type || 'standard',
          risk_tier: a?.risk_tier || 'low',
          risk_score: a?.risk_score || 0,
          is_center: id === accountId,
          in_cycle: cycleNodes.has(id),
          degree_centrality: nodes.size > 1 ? Math.round(((inDeg + outDeg) / (nodes.size - 1)) * 10000) / 10000 : 0,
          in_degree: inDeg,
          out_degree: outDeg,
        }
      })
      const eOut: any[] = []
      for (const u of subNodes) {
        const m = adj.get(u)
        if (!m) continue
        for (const [v, data] of m.entries()) {
          if (!subNodes.has(v)) continue
          const inCycleEdge = cycles.some((c) => {
            const idx = c.indexOf(u)
            return idx !== -1 && c[(idx + 1) % c.length] === v
          })
          eOut.push({ id: `${u}->${v}`, source: u, target: v, ...data, in_cycle: inCycleEdge, suspicious: data.suspicious || inCycleEdge })
        }
      }
      const incSum = store.transactions.filter((t) => t.receiver_account === accountId).reduce((s, t) => s + t.amount, 0)
      const outSum = store.transactions.filter((t) => t.sender_account === accountId).reduce((s, t) => s + t.amount, 0)
      const recent = store.transactions.filter((t) => t.sender_account === accountId || t.receiver_account === accountId).slice(-30)
      return {
        data: {
          center_account: accountId,
          found: true,
          nodes: nOut,
          edges: eOut,
          stats: {
            in_degree: inAdj.get(accountId)?.size ?? 0,
            out_degree: adj.get(accountId)?.size ?? 0,
            total_incoming: Math.round(incSum * 100) / 100,
            total_outgoing: Math.round(outSum * 100) / 100,
            connected_components: connectedComponentsCount(nodes, adj, inAdj),
            cycles_involving_account: cycles,
          },
          recent_transactions: recent,
        } as T,
      }
    }

    if (path === '/api/network/overview') {
      const minAmount = params.min_amount !== undefined ? Number(params.min_amount) : undefined
      const { nodes, adj, inAdj } = buildGraph(store.transactions, minAmount)
      const cycles = findCycles(adj, 6, 15)
      const cycleNodes = new Set(cycles.flat())
      const acctMap = new Map(store.accounts.map((a) => [a.account_number, a]))
      const nOut = Array.from(nodes).map((id) => {
        const a = acctMap.get(id)
        const inDeg = inAdj.get(id)?.size ?? 0
        const outDeg = adj.get(id)?.size ?? 0
        return {
          id,
          label: id,
          holder_name: a?.holder_name || id,
          risk_tier: a?.risk_tier || 'low',
          risk_score: a?.risk_score || 0,
          in_cycle: cycleNodes.has(id),
          degree_centrality: nodes.size > 1 ? Math.round(((inDeg + outDeg) / (nodes.size - 1)) * 10000) / 10000 : 0,
          in_degree: inDeg,
          out_degree: outDeg,
        }
      })
      const eOut: any[] = []
      for (const [u, m] of adj.entries()) {
        for (const [v, data] of m.entries()) {
          const inCycleEdge = cycles.some((c) => {
            const idx = c.indexOf(u)
            return idx !== -1 && c[(idx + 1) % c.length] === v
          })
          eOut.push({ id: `${u}->${v}`, source: u, target: v, ...data, in_cycle: inCycleEdge })
        }
      }
      return {
        data: {
          nodes: nOut,
          edges: eOut,
          stats: { total_nodes: nodes.size, total_edges: eOut.length, connected_components: connectedComponentsCount(nodes, adj, inAdj), cycles },
        } as T,
      }
    }

    if (path === '/api/network/trace') {
      const src = String(params.source || '').toUpperCase()
      const dst = params.target ? String(params.target).toUpperCase() : ''
      const maxHops = Math.min(6, Number(params.max_hops || 5))
      const { nodes, adj } = buildGraph(store.transactions, params.min_amount !== undefined ? Number(params.min_amount) : undefined)
      if (!nodes.has(src)) return { data: { found: false, message: `Account '${src}' not found.`, paths: [], nodes: [], edges: [] } as T }

      const paths: string[][] = []
      const dfs = (curr: string, pathArr: string[]) => {
        if (paths.length >= 12) return
        if (dst && curr === dst && pathArr.length >= 2) {
          paths.push([...pathArr])
          return
        }
        if (!dst && pathArr.length >= 2) paths.push([...pathArr])
        if (pathArr.length > maxHops) return
        const m = adj.get(curr)
        if (!m) return
        for (const nxt of m.keys()) {
          if (!pathArr.includes(nxt)) {
            pathArr.push(nxt)
            dfs(nxt, pathArr)
            pathArr.pop()
          }
        }
      }
      dfs(src, [src])
      if (paths.length === 0) return { data: { found: false, message: `No directed path found from ${src}${dst ? ` to ${dst}` : ''}.`, paths: [], nodes: [], edges: [] } as T }

      const pNodes = new Set(paths.flat())
      const pEdges = new Set<string>()
      const pathDetails = paths.map((p) => {
        let total = 0
        const legs = []
        for (let i = 0; i < p.length - 1; i++) {
          pEdges.add(`${p[i]}->${p[i + 1]}`)
          const e = adj.get(p[i])!.get(p[i + 1])!
          total += e.total_amount
          legs.push({ from: p[i], to: p[i + 1], total_amount: e.total_amount, tx_count: e.tx_count, tx_ids: e.tx_ids })
        }
        return { nodes: p, hop_count: p.length - 1, cumulative_edge_amount: Math.round(total * 100) / 100, legs }
      })
      const acctMap = new Map(store.accounts.map((a) => [a.account_number, a]))
      return {
        data: {
          found: true,
          source_account: src,
          target_account: dst || null,
          shortest_path: paths.sort((a, b) => a.length - b.length)[0],
          paths: pathDetails,
          nodes: Array.from(pNodes).map((id) => ({ id, label: id, ...(acctMap.get(id) || { holder_name: id, risk_tier: 'low', risk_score: 0 }), is_source: id === src, is_target: id === dst })),
          edges: Array.from(pEdges).map((k) => {
            const [u, v] = k.split('->')
            return { id: k, source: u, target: v, ...adj.get(u)!.get(v)!, suspicious: true }
          }),
        } as T,
      }
    }

    // Evidence
    if (path === '/api/evidence') {
      const invCodeMap = new Map(store.investigations.map((i) => [i.id, i.case_code]))
      let items = [...store.evidence].reverse()
      if (params.evidence_type && params.evidence_type !== 'all') items = items.filter((e) => e.evidence_type === params.evidence_type)
      return { data: items.map((e) => ({ ...e, case_code: invCodeMap.get(e.investigation_id) || '' })) as T }
    }

    // Compliance
    if (path === '/api/compliance/rules') return { data: store.compliance_rules as T }
    if (path === '/api/compliance/history') return { data: store.rule_history.slice(0, 60) as T }

    // Reports
    if (path === '/api/reports') {
      const invMap = new Map(store.investigations.map((i) => [i.id, i]))
      return {
        data: store.reports.map((r) => ({
          id: r.id,
          report_code: r.report_code,
          investigation_id: r.investigation_id,
          case_code: invMap.get(r.investigation_id)?.case_code || '',
          status: invMap.get(r.investigation_id)?.status || '',
          risk_score: invMap.get(r.investigation_id)?.risk_score ?? null,
          version: r.version,
          title: r.title,
          generated_at: r.generated_at,
        })) as T,
      }
    }

    // Audit
    if (path === '/api/audit') {
      let logs = [...store.audit_logs]
      if (params.event_type && params.event_type !== 'all') logs = logs.filter((l) => l.event_type === params.event_type)
      if (params.investigation_id) logs = logs.filter((l) => l.investigation_id === Number(params.investigation_id))
      return { data: logs as T }
    }

    throw httpError(404, `Unknown static API route: ${path}`)
  },

  async post<T = any>(rawUrl: string, body?: any, _config?: any): Promise<{ data: T }> {
    const store = loadStore()
    const { path, params } = parseUrl(rawUrl)

    // Auth
    if (path === '/api/auth/login') {
      const user = store.users.find((u) => u.email.toLowerCase() === String(body?.email || '').toLowerCase())
      if (!user || user.password !== body?.password) throw httpError(401, 'Invalid email or password.')
      pushAudit(store, 'user_login', { actor_email: user.email, actor_type: 'user', resource_type: 'auth', resource_id: user.email, details: { role: user.role_name } })
      saveStore(store)
      return { data: { access_token: `static-jwt-${user.id}-${shortHex(8)}`, token_type: 'bearer', user: toPublicUser(user) } as T }
    }

    if (path === '/api/auth/register') {
      const email = String(body?.email || '').toLowerCase()
      if (store.users.some((u) => u.email === email)) throw httpError(400, 'An account with this email already exists.')
      const role = (body?.role_name in ROLE_PERMISSIONS ? body.role_name : 'Financial Investigator') as any
      const newUser = {
        id: nextId(store, 'user'),
        email,
        full_name: String(body?.full_name || 'Demo User'),
        password: String(body?.password || 'Demo@123'),
        role_name: role,
        department: String(body?.department || 'Financial Crime Intelligence'),
        is_active: true,
        created_at: nowIso(),
      }
      store.users.push(newUser)
      pushAudit(store, 'user_registered', { actor_email: email, actor_type: 'user', resource_type: 'user', resource_id: String(newUser.id), details: { role } })
      saveStore(store)
      return { data: { access_token: `static-jwt-${newUser.id}-${shortHex(8)}`, token_type: 'bearer', user: toPublicUser(newUser) } as T }
    }

    // CSV Upload (client-side)
    if (path === '/api/transactions/upload') {
      const user = requireAuthRole(['Administrator', 'Financial Investigator'], store)
      const file = body instanceof FormData ? (body.get('file') as File | null) : null
      if (!file) throw httpError(400, 'No CSV file provided.')
      const text = await file.text()
      try {
        const previewOnly = String(params.preview_only) === 'true'
        const result = parseCsvText(text, file.name, store, previewOnly)
        if (!previewOnly && result.imported_rows > 0) {
          pushAudit(store, 'csv_processed_by', { actor_email: user.email, actor_type: 'user', resource_type: 'csv', resource_id: result.batch_code })
          saveStore(store)
        }
        return { data: result as T }
      } catch (err: any) {
        throw httpError(400, err.message || 'CSV validation failed.')
      }
    }

    // Detection
    if (path === '/api/detection/run') {
      const user = requireAuthRole(['Administrator', 'Financial Investigator'], store)
      const res = runDetectionInternal(store, body || {}, user.email)
      saveStore(store)
      return { data: res as T }
    }

    // Demo full workflow
    if (path === '/api/demo/run-full-workflow') {
      const user = requireAuthRole(['Administrator', 'Financial Investigator'], store)
      runDetectionInternal(store, {}, user.email)
      const alert = store.alerts.find((a) => a.detection_type.toLowerCase().includes('circular')) || store.alerts[0]
      if (!alert) throw httpError(500, 'Detection did not generate any alerts.')
      const inv = {
        id: nextId(store, 'investigation'),
        case_code: `CASE-${shortHex(6)}`,
        title: `${alert.detection_type} — ${alert.transaction_id}`,
        description: alert.explanation,
        alert_id: alert.id,
        primary_transaction_id: alert.transaction_id,
        primary_accounts: [...alert.account_ids],
        status: 'New',
        priority: alert.severity,
        assigned_to_id: user.id,
        created_by_id: user.id,
        summary: '',
        risk_score: null,
        risk_category: null,
        started_at: null,
        completed_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      }
      store.investigations.push(inv)
      runMultiAgentInvestigation(store, inv, user.email)
      saveStore(store)
      return { data: { investigation_id: inv.id, case_code: inv.case_code, status: inv.status, risk_score: inv.risk_score, risk_category: inv.risk_category } as T }
    }

    // Investigations
    if (path === '/api/investigations') {
      const user = requireAuthRole(['Administrator', 'Financial Investigator'], store)
      const alert = body?.alert_id ? store.alerts.find((a) => a.id === Number(body.alert_id)) : null
      const inv = {
        id: nextId(store, 'investigation'),
        case_code: `CASE-${shortHex(6)}`,
        title: body?.title || (alert ? `${alert.detection_type} — ${alert.transaction_id}` : `Investigation on ${body?.primary_transaction_id || 'Suspicious Activity'}`),
        description: body?.description || alert?.explanation || '',
        alert_id: alert?.id ?? null,
        primary_transaction_id: body?.primary_transaction_id || alert?.transaction_id || null,
        primary_accounts: body?.primary_accounts?.length ? body.primary_accounts : alert?.account_ids || [],
        status: 'New',
        priority: body?.priority || alert?.severity || 'medium',
        assigned_to_id: user.id,
        created_by_id: user.id,
        summary: '',
        risk_score: null,
        risk_category: null,
        started_at: null,
        completed_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      }
      store.investigations.push(inv)
      pushAudit(store, 'investigation_created', { actor_email: user.email, actor_type: 'user', investigation_id: inv.id, resource_type: 'investigation', resource_id: inv.case_code })
      saveStore(store)
      return { data: serializeInvestigationSummary(store, inv) as T }
    }

    const startMatch = path.match(/^\/api\/investigations\/(\d+)\/start$/)
    if (startMatch) {
      const user = requireAuthRole(['Administrator', 'Financial Investigator'], store)
      const invId = Number(startMatch[1])
      const inv = store.investigations.find((i) => i.id === invId)
      if (!inv) throw httpError(404, 'Investigation not found.')
      runMultiAgentInvestigation(store, inv, user.email)
      saveStore(store)
      return { data: getInvestigationDetail(store, invId) as T }
    }

    const reportMatch = path.match(/^\/api\/investigations\/(\d+)\/report$/)
    if (reportMatch) {
      const invId = Number(reportMatch[1])
      const inv = store.investigations.find((i) => i.id === invId)
      if (!inv) throw httpError(404, 'Investigation not found.')
      const rpt = buildReportPayload(store, inv)
      saveStore(store)
      return { data: rpt as T }
    }

    const decisionMatch = path.match(/^\/api\/investigations\/(\d+)\/decision$/)
    if (decisionMatch) {
      const user = getActiveUser(store)
      const invId = Number(decisionMatch[1])
      const inv = store.investigations.find((i) => i.id === invId)
      if (!inv) throw httpError(404, 'Investigation not found.')
      const map: Record<string, string> = { approve: 'Approved', reject: 'Rejected', escalate: 'Escalated', request_more_evidence: 'Investigating', close: 'Closed' }
      const action = String(body?.decision || 'comment').toLowerCase()
      const prevStatus = inv.status
      const newStatus = map[action] || prevStatus
      inv.status = newStatus
      inv.updated_at = nowIso()
      const dec = {
        id: nextId(store, 'decision'),
        investigation_id: inv.id,
        decision: action,
        comments: String(body?.comments || ''),
        previous_status: prevStatus,
        new_status: newStatus,
        reviewer: user.full_name,
        reviewer_email: user.email,
        decided_at: nowIso(),
      }
      store.decisions.unshift(dec)
      pushAudit(store, action === 'comment' ? 'investigator_comment_added' : 'human_decision_recorded', {
        actor_email: user.email,
        actor_type: 'user',
        investigation_id: inv.id,
        resource_type: 'investigation',
        resource_id: inv.case_code,
        details: { decision: action, previous_status: prevStatus, new_status: newStatus },
      })
      saveStore(store)
      return { data: dec as T }
    }

    // Compliance
    if (path === '/api/compliance/evaluate') {
      const user = getActiveUser(store)
      const results = evaluateComplianceRules(store, undefined, undefined, null, true)
      pushAudit(store, 'compliance_rules_evaluated', { actor_email: user.email, actor_type: 'user', resource_type: 'compliance_engine', resource_id: 'all_rules', details: { evaluated: results.length, triggered: results.filter((r) => r.triggered).length } })
      saveStore(store)
      return { data: { disclaimer: 'Configurable demonstration rules only.', results } as T }
    }

    if (path === '/api/compliance/rules') {
      const user = requireAuthRole(['Administrator', 'Compliance Reviewer'], store)
      const code = String(body?.rule_code || '').toUpperCase()
      if (store.compliance_rules.some((r) => r.rule_code === code)) throw httpError(400, `Rule code '${code}' already exists.`)
      const rule = {
        id: nextId(store, 'rule'),
        rule_code: code,
        name: body?.name,
        description: body?.description,
        category: body?.category || 'transaction_monitoring',
        rule_type: body?.rule_type,
        threshold_config: body?.threshold_config || {},
        severity: body?.severity || 'medium',
        is_enabled: true,
        is_demo_rule: true,
        reference_note: 'Configurable demonstration investigation rule — NOT an official statutory or regulatory determination.',
        created_at: nowIso(),
        updated_at: nowIso(),
      }
      store.compliance_rules.push(rule)
      pushAudit(store, 'compliance_rule_created', { actor_email: user.email, actor_type: 'user', resource_type: 'compliance_rule', resource_id: code })
      saveStore(store)
      return { data: rule as T }
    }

    // Grounded Ask FinAgent AI
    if (path === '/api/assistant/ask') {
      const question = String(body?.question || '')
      const ql = question.toLowerCase()
      const inv = body?.investigation_id ? store.investigations.find((i) => i.id === Number(body.investigation_id)) : null
      const accMatch = question.toUpperCase().match(/\bACC-\d+\b/)
      const txMatch = question.toUpperCase().match(/\bTXN-\d+\b/)
      const targetAcc = body?.account_id || accMatch?.[0] || inv?.primary_accounts?.[0]
      const targetTx = body?.transaction_id || txMatch?.[0] || inv?.primary_transaction_id
      const facts: any[] = []
      const parts: string[] = []
      const sources: string[] = []

      if (targetTx && /(why|flag|alert|tx|transaction)/.test(ql)) {
        const tx = store.transactions.find((t) => t.transaction_id === targetTx)
        const alt = store.alerts.find((a) => a.transaction_id === targetTx)
        if (tx) {
          facts.push({ type: 'transaction_record', reference: tx.transaction_id, detail: `${tx.sender_account} -> ${tx.receiver_account}, ${tx.currency} ${tx.amount.toLocaleString('en-IN')} on ${tx.timestamp.slice(0, 19)}` })
          sources.push(tx.transaction_id)
        }
        if (alt) {
          facts.push({ type: 'alert_record', reference: alt.alert_code, detail: `${alt.detection_type} | severity=${alt.severity} | score=${alt.anomaly_score.toFixed(2)}` })
          parts.push(`Transaction ${targetTx} was flagged by ${alt.alert_code} (${alt.detection_type}, score=${alt.anomaly_score.toFixed(2)}). Remember: anomalies require human review, not confirmed fraud.`)
        }
      }
      if (targetAcc && /(connect|trace|money|flow|network|path|account|cycle|loop)/.test(ql)) {
        const { adj, inAdj } = buildGraph(store.transactions)
        const neighbors = new Set<string>([...(adj.get(targetAcc)?.keys() || []), ...(inAdj.get(targetAcc) || [])])
        const cycles = findCycles(adj, 6, 10, new Set([targetAcc]))
        facts.push({
          type: 'network_stats',
          reference: `graph:${targetAcc}`,
          detail: `${neighbors.size} direct connection(s): ${Array.from(neighbors).join(', ') || 'none'}. Circular cycle(s): ${cycles.length}.`,
        })
        parts.push(
          `From the static transaction dataset, ${targetAcc} connects directly to ${neighbors.size} account(s) (${Array.from(neighbors).slice(0, 8).join(', ')}). ` +
            (cycles.length ? `Circular flow detected: ${cycles[0].join(' -> ')} -> ${cycles[0][0]}.` : 'No circular cycles involve this account.')
        )
      }
      if (inv && /(evidence|support|proof)/.test(ql)) {
        const ev = store.evidence.filter((e) => e.investigation_id === inv.id)
        for (const e of ev.slice(0, 6)) facts.push({ type: 'evidence_item', reference: e.evidence_code, detail: `[${e.verification_status}] ${e.title}` })
        parts.push(`Case ${inv.case_code} has ${ev.length} linked evidence record(s).`)
      }
      if (inv && /(rule|compliance|trigger)/.test(ql)) {
        const trig = store.rule_history.filter((r) => r.investigation_id === inv.id && r.triggered)
        for (const r of trig) facts.push({ type: 'demo_rule_match', reference: r.rule_code, detail: r.explanation })
        parts.push(`${trig.length} configurable demonstration rule(s) triggered on ${inv.case_code}: ${trig.map((t) => t.rule_code).join(', ') || 'None'}.`)
      }
      if (inv && /(missing|gap|limit)/.test(ql)) {
        const risk = store.risk_assessments.filter((r) => r.investigation_id === inv.id).slice(-1)[0]
        const missing = risk?.missing_evidence || ['KYC documents', 'Counterparty invoices', 'Customer explanation']
        for (const m of missing) facts.push({ type: 'missing_evidence', reference: inv.case_code, detail: m })
        parts.push(`Information still missing: ${missing.join('; ')}.`)
      }
      if (parts.length === 0) {
        parts.push(
          `The static dataset contains ${store.transactions.length} transactions, ${store.alerts.length} suspicious alerts, and ${store.investigations.length} case(s). Try asking: "Trace the money movement from ACC-301" or "Which detection rules were triggered?"`
        )
      }

      return {
        data: {
          question,
          explanation: parts.join(' '),
          mode: 'static_grounded',
          retrieved_facts: facts,
          source_transaction_ids: Array.from(new Set(sources)),
          disclaimer: 'Retrieved facts come directly from the static client-side dataset.',
        } as T,
      }
    }

    throw httpError(404, `Unknown static POST route: ${path}`)
  },

  async patch<T = any>(rawUrl: string, body?: any): Promise<{ data: T }> {
    const store = loadStore()
    const { path } = parseUrl(rawUrl)
    const ruleMatch = path.match(/^\/api\/compliance\/rules\/(\d+)$/)
    if (ruleMatch) {
      const user = requireAuthRole(['Administrator', 'Compliance Reviewer'], store)
      const rule = store.compliance_rules.find((r) => r.id === Number(ruleMatch[1]))
      if (!rule) throw httpError(404, 'Compliance rule not found.')
      Object.assign(rule, body || {}, { updated_at: nowIso() })
      pushAudit(store, 'compliance_rule_updated', { actor_email: user.email, actor_type: 'user', resource_type: 'compliance_rule', resource_id: rule.rule_code, details: body || {} })
      saveStore(store)
      return { data: rule as T }
    }
    throw httpError(404, `Unknown static PATCH route: ${path}`)
  },
}
