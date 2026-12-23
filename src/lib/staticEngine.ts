import rawTransactionsJson from '../data/staticTransactions.json'
import {
  DEFAULT_COMPLIANCE_RULES,
  DEFAULT_USERS,
  ROLE_PERMISSIONS,
  SYNTHETIC_ACCOUNTS,
  type ComplianceRuleSeed,
  type RawTransaction,
  type StaticUserRecord,
} from '../data/staticDataset'
import { buildInvestigationPdfBlob } from './pdfExport'

const STORE_KEY = 'finagent_static_store_v1'

interface TxRecord extends RawTransaction {
  id: number
  risk_status: string
  anomaly_score: number
  is_suspicious: boolean
  import_batch_id: number | null
}

interface AccountRecord {
  account_number: string
  holder_name: string
  account_type: string
  institution: string
  risk_tier: string
  risk_score: number
  baseline_avg_amount: number
  total_incoming: number
  total_outgoing: number
  tx_count: number
  is_flagged: boolean
}

interface AlertRecord {
  id: number
  alert_code: string
  transaction_id: string
  account_ids: string[]
  detection_type: string
  triggered_indicators: string[]
  explanation: string
  anomaly_score: number
  severity: string
  status: string
  supporting_transaction_ids: string[]
  detection_metadata: Record<string, any>
  detected_at: string
}

interface StaticStore {
  users: StaticUserRecord[]
  transactions: TxRecord[]
  accounts: AccountRecord[]
  alerts: AlertRecord[]
  investigations: any[]
  agent_executions: any[]
  agent_findings: any[]
  evidence: any[]
  compliance_rules: ComplianceRuleSeed[]
  rule_history: any[]
  risk_assessments: any[]
  reports: any[]
  decisions: any[]
  audit_logs: any[]
  next_ids: Record<string, number>
}

function nowIso(): string {
  return new Date().toISOString()
}

function shortHex(len = 8): string {
  const chars = '0123456789ABCDEF'
  let out = ''
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

function severityFromScore(score: number): string {
  if (score >= 0.82) return 'critical'
  if (score >= 0.65) return 'high'
  if (score >= 0.45) return 'medium'
  return 'low'
}

function nextId(store: StaticStore, key: string): number {
  const val = store.next_ids[key] ?? 1
  store.next_ids[key] = val + 1
  return val
}

function pushAudit(
  store: StaticStore,
  event_type: string,
  opts: {
    actor_email?: string
    actor_type?: string
    investigation_id?: number | null
    resource_type?: string
    resource_id?: string
    details?: Record<string, any>
  } = {}
) {
  store.audit_logs.unshift({
    id: nextId(store, 'audit'),
    event_code: `AUD-${shortHex(10)}`,
    actor_email: opts.actor_email || 'system@finagent.local',
    actor_type: opts.actor_type || 'system',
    event_type,
    investigation_id: opts.investigation_id ?? null,
    resource_type: opts.resource_type || 'system',
    resource_id: opts.resource_id || '',
    details: opts.details || {},
    created_at: nowIso(),
  })
  if (store.audit_logs.length > 300) store.audit_logs.length = 300
}

function buildGraph(txs: TxRecord[], minAmount?: number) {
  const nodes = new Set<string>()
  const adj = new Map<string, Map<string, { total_amount: number; tx_count: number; tx_ids: string[]; suspicious: boolean; max_anomaly: number; currency: string }>>()
  const inAdj = new Map<string, Set<string>>()

  for (const tx of txs) {
    if (minAmount !== undefined && tx.amount < minAmount) continue
    nodes.add(tx.sender_account)
    nodes.add(tx.receiver_account)
    if (!adj.has(tx.sender_account)) adj.set(tx.sender_account, new Map())
    if (!inAdj.has(tx.receiver_account)) inAdj.set(tx.receiver_account, new Set())
    inAdj.get(tx.receiver_account)!.add(tx.sender_account)
    const edges = adj.get(tx.sender_account)!
    const prev = edges.get(tx.receiver_account)
    if (prev) {
      prev.total_amount += tx.amount
      prev.tx_count += 1
      prev.tx_ids.push(tx.transaction_id)
      prev.suspicious = prev.suspicious || tx.is_suspicious
      prev.max_anomaly = Math.max(prev.max_anomaly, tx.anomaly_score)
    } else {
      edges.set(tx.receiver_account, {
        total_amount: tx.amount,
        tx_count: 1,
        tx_ids: [tx.transaction_id],
        suspicious: tx.is_suspicious,
        max_anomaly: tx.anomaly_score,
        currency: tx.currency,
      })
    }
  }
  return { nodes, adj, inAdj }
}

function findCycles(adj: Map<string, Map<string, any>>, maxLen = 6, limit = 25, targetAccounts?: Set<string>): string[][] {
  const sortedNodes =
    targetAccounts && targetAccounts.size > 0
      ? Array.from(targetAccounts).filter((n) => adj.has(n)).sort()
      : Array.from(adj.keys()).sort()
  const found: string[][] = []
  const seen = new Set<string>()

  const canonicalKey = (cycle: string[]): string => {
    let best = cycle.join('->')
    for (let i = 1; i < cycle.length; i++) {
      const rot = [...cycle.slice(i), ...cycle.slice(0, i)].join('->')
      if (rot < best) best = rot
    }
    return best
  }

  const dfs = (start: string, curr: string, path: string[]) => {
    if (found.length >= limit) return
    const neighbors = adj.get(curr)
    if (!neighbors) return
    for (const nxt of neighbors.keys()) {
      if (nxt === start && path.length >= 3) {
        const key = canonicalKey(path)
        if (!seen.has(key)) {
          seen.add(key)
          found.push([...path])
        }
      } else if (path.length < maxLen && !path.includes(nxt) && (targetAccounts ? true : nxt > start)) {
        path.push(nxt)
        dfs(start, nxt, path)
        path.pop()
      }
    }
  }

  for (const s of sortedNodes) {
    dfs(s, s, [s])
    if (found.length >= limit) break
  }
  return found
}

function connectedComponentsCount(nodes: Set<string>, adj: Map<string, Map<string, any>>, inAdj: Map<string, Set<string>>): number {
  const visited = new Set<string>()
  let count = 0
  for (const n of nodes) {
    if (visited.has(n)) continue
    count++
    const stack = [n]
    visited.add(n)
    while (stack.length > 0) {
      const c = stack.pop()!
      const outN = adj.get(c) ? Array.from(adj.get(c)!.keys()) : []
      const inN = inAdj.get(c) ? Array.from(inAdj.get(c)!) : []
      for (const nxt of [...outN, ...inN]) {
        if (nodes.has(nxt) && !visited.has(nxt)) {
          visited.add(nxt)
          stack.push(nxt)
        }
      }
    }
  }
  return count
}

function syncAccounts(store: StaticStore) {
  const stats = new Map<string, { amounts: number[]; inc: number; out: number; count: number; maxScore: number; suspCount: number }>()
  for (const tx of store.transactions) {
    for (const [role, acct] of [['s', tx.sender_account], ['r', tx.receiver_account]] as const) {
      if (!stats.has(acct)) stats.set(acct, { amounts: [], inc: 0, out: 0, count: 0, maxScore: 0, suspCount: 0 })
      const st = stats.get(acct)!
      st.amounts.push(tx.amount)
      st.count += 1
      if (role === 's') st.out += tx.amount
      else st.inc += tx.amount
      if (tx.anomaly_score > st.maxScore) st.maxScore = tx.anomaly_score
      if (tx.is_suspicious) st.suspCount += 1
    }
  }
  const accounts: AccountRecord[] = []
  for (const [acct, st] of stats.entries()) {
    const avg = st.amounts.length ? st.amounts.reduce((a, b) => a + b, 0) / st.amounts.length : 0
    const riskScore = Math.min(100, Math.round(st.maxScore * 1000) / 10)
    const tier =
      riskScore >= 80 || st.suspCount >= 4
        ? 'critical'
        : riskScore >= 60 || st.suspCount >= 2
        ? 'high'
        : riskScore >= 35 || st.suspCount >= 1
        ? 'medium'
        : 'low'
    const [holder, type, inst] = SYNTHETIC_ACCOUNTS[acct] || [`Account Holder ${acct}`, 'standard', 'Synthetic Commercial Bank']
    accounts.push({
      account_number: acct,
      holder_name: holder,
      account_type: type,
      institution: inst,
      risk_tier: tier,
      risk_score: riskScore,
      baseline_avg_amount: Math.round(avg * 100) / 100,
      total_incoming: Math.round(st.inc * 100) / 100,
      total_outgoing: Math.round(st.out * 100) / 100,
      tx_count: st.count,
      is_flagged: st.suspCount > 0,
    })
  }
  accounts.sort((a, b) => b.risk_score - a.risk_score)
  store.accounts = accounts
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0
  const s = [...vals].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]
}

function quantile(vals: number[], q: number): number {
  if (vals.length === 0) return 0
  const s = [...vals].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return s[base + 1] !== undefined ? s[base] + rest * (s[base + 1] - s[base]) : s[base]
}

export function runDetectionInternal(store: StaticStore, params: Record<string, any> = {}, actorEmail = 'system@finagent.local') {
  const contamination = Number(params.contamination ?? 0.12)
  const largeMult = Number(params.large_tx_multiplier ?? 3.5)
  const rapidMins = Number(params.rapid_window_minutes ?? 15)
  const rapidCnt = Number(params.rapid_tx_count ?? 3)
  const splitHrs = Number(params.split_window_hours ?? 24)
  const splitCnt = Number(params.split_min_count ?? 3)
  const splitTarget = 300000

  const txs = [...store.transactions].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
  if (txs.length === 0) {
    return { analyzed_transactions: 0, suspicious_transactions: 0, alerts_created: 0, alerts_updated: 0, circular_patterns_found: 0 }
  }

  const amounts = txs.map((t) => t.amount)
  const q1 = quantile(amounts, 0.25)
  const q3 = quantile(amounts, 0.75)
  const iqr = Math.max(q3 - q1, 1)
  const globalHighFence = Math.max(q3 + 3 * iqr, median(amounts) * 6)

  const bySender = new Map<string, TxRecord[]>()
  const byReceiver = new Map<string, TxRecord[]>()
  for (const t of txs) {
    if (!bySender.has(t.sender_account)) bySender.set(t.sender_account, [])
    bySender.get(t.sender_account)!.push(t)
    if (!byReceiver.has(t.receiver_account)) byReceiver.set(t.receiver_account, [])
    byReceiver.get(t.receiver_account)!.push(t)
  }

  const indicators = new Map<string, Set<string>>()
  const supporting = new Map<string, Set<string>>()
  const boost = new Map<string, number>()
  const addInd = (tid: string, name: string, pts: number, sup?: string[]) => {
    if (!indicators.has(tid)) indicators.set(tid, new Set())
    if (!supporting.has(tid)) supporting.set(tid, new Set([tid]))
    if (!indicators.get(tid)!.has(name)) {
      indicators.get(tid)!.add(name)
      boost.set(tid, (boost.get(tid) ?? 0) + pts)
    }
    for (const s of sup || []) supporting.get(tid)!.add(s)
  }

  // 1. Rapid successive transfers
  for (const list of bySender.values()) {
    for (let i = 0; i < list.length; i++) {
      const t0 = Date.parse(list[i].timestamp)
      const win = list.filter((x) => {
        const dt = (Date.parse(x.timestamp) - t0) / 60000
        return dt >= 0 && dt <= rapidMins
      })
      if (win.length >= rapidCnt) {
        const ids = win.map((w) => w.transaction_id)
        for (const w of win) addInd(w.transaction_id, 'rapid_successive_transfers', 0.28, ids)
      }
    }
  }

  // 2. Multi-incoming then outgoing (pass-through)
  for (const [acct, inc] of byReceiver.entries()) {
    const out = bySender.get(acct) || []
    if (inc.length >= 2 && out.length >= 2) {
      for (const o of out) {
        const ot = Date.parse(o.timestamp)
        const recentIn = inc.filter((x) => {
          const hrs = (ot - Date.parse(x.timestamp)) / 3600000
          return hrs >= 0 && hrs <= 6
        })
        const distinctSenders = new Set(recentIn.map((x) => x.sender_account))
        if (recentIn.length >= 2 && distinctSenders.size >= 2) {
          addInd(o.transaction_id, 'multi_incoming_then_outgoing', 0.26, [...recentIn.map((x) => x.transaction_id), o.transaction_id])
        }
      }
    }
  }

  // 3. Transaction splitting just below INR 300,000
  const loBand = splitTarget * 0.6
  const hiBand = splitTarget * 0.999
  for (const list of bySender.values()) {
    const near = list.filter((x) => x.amount >= loBand && x.amount <= hiBand)
    for (let i = 0; i < near.length; i++) {
      const t0 = Date.parse(near[i].timestamp)
      const win = near.filter((x) => {
        const hrs = (Date.parse(x.timestamp) - t0) / 3600000
        return hrs >= 0 && hrs <= splitHrs
      })
      if (win.length >= splitCnt) {
        const ids = win.map((w) => w.transaction_id)
        for (const w of win) addInd(w.transaction_id, 'transaction_splitting', 0.34, ids)
      }
    }
  }

  // 4. Sudden activity spike
  const medVol = median(Array.from(bySender.values()).map((l) => l.length))
  for (const list of bySender.values()) {
    for (let i = 0; i < list.length; i++) {
      const t0 = Date.parse(list[i].timestamp)
      const dayWin = list.filter((x) => {
        const hrs = (Date.parse(x.timestamp) - t0) / 3600000
        return hrs >= 0 && hrs <= 24
      })
      if (dayWin.length >= Math.max(5, Math.floor(medVol * 2.5))) {
        const ids = dayWin.map((w) => w.transaction_id)
        for (const w of dayWin) addInd(w.transaction_id, 'sudden_activity_spike', 0.18, ids)
      }
    }
  }

  // 5. Circular transaction patterns
  const { adj } = buildGraph(txs)
  const cycles = findCycles(adj, 6, 50)
  for (const c of cycles) {
    const cIds: string[] = []
    for (let i = 0; i < c.length; i++) {
      const e = adj.get(c[i])?.get(c[(i + 1) % c.length])
      if (e) cIds.push(...e.tx_ids)
    }
    for (const tid of cIds) addInd(tid, 'circular_transaction_pattern', 0.42, cIds)
  }

  // 6. Per-account baseline + global fence + robust statistical score
  const existingByTx = new Map(store.alerts.map((a) => [a.transaction_id, a]))
  const attachedTxIds = new Set(store.investigations.map((i) => i.primary_transaction_id).filter(Boolean))
  const medLog = median(amounts.map((a) => Math.log1p(a)))
  const madLog = Math.max(median(amounts.map((a) => Math.abs(Math.log1p(a) - medLog))), 0.35)

  let alertsCreated = 0
  let alertsUpdated = 0
  let suspCount = 0

  for (const tx of txs) {
    const sList = bySender.get(tx.sender_account) || [tx]
    const sMed = median(sList.map((x) => x.amount))
    const sRatio = tx.amount / Math.max(sMed, 1)
    const robustZ = Math.abs(Math.log1p(tx.amount) - medLog) / (1.4826 * madLog)
    const statScore = Math.min(1, Math.max(0, robustZ / 4.2))

    if (sList.length >= 3 && sRatio >= largeMult && tx.amount >= 100000) {
      addInd(tx.transaction_id, 'account_baseline_large_transfer', 0.30)
    } else if (tx.amount >= globalHighFence && tx.amount >= 300000) {
      addInd(tx.transaction_id, 'unusually_large_transaction', 0.32)
    }
    if (statScore >= 0.78 && tx.amount >= 100000) {
      addInd(tx.transaction_id, 'statistical_outlier', 0.14)
    }

    const indList = Array.from(indicators.get(tx.transaction_id) || [])
    const combined = Math.min(0.99, Math.max(0, 0.32 * statScore + (boost.get(tx.transaction_id) ?? 0)))
    const isSuspicious =
      (indList.length >= 1 && combined >= 0.42) ||
      indList.includes('circular_transaction_pattern') ||
      indList.includes('transaction_splitting')

    tx.anomaly_score = Math.round(combined * 10000) / 10000
    tx.is_suspicious = isSuspicious
    tx.risk_status = isSuspicious ? severityFromScore(combined) : 'normal'

    if (!isSuspicious) continue
    suspCount++

    const dtype = indList.includes('circular_transaction_pattern')
      ? 'Circular Transaction Pattern'
      : indList.includes('transaction_splitting')
      ? 'Transaction Splitting Pattern'
      : indList.includes('rapid_successive_transfers') && indList.includes('multi_incoming_then_outgoing')
      ? 'Pass-Through & Rapid Velocity'
      : indList.includes('rapid_successive_transfers')
      ? 'Rapid Successive Transfers'
      : indList.includes('account_baseline_large_transfer') || indList.includes('unusually_large_transaction')
      ? 'Unusually Large Transfer'
      : indList.includes('sudden_activity_spike')
      ? 'Sudden Account Activity Spike'
      : 'Statistical Anomaly'

    const readable = indList.map((i) => i.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))
    const explanation =
      `Suspicious activity indicator (NOT confirmed fraud): Transaction ${tx.transaction_id} ` +
      `(${tx.sender_account} -> ${tx.receiver_account}, ${tx.currency} ${tx.amount.toLocaleString('en-IN')}) ` +
      `triggered ${indList.length} indicator(s): ${readable.join(', ')}. ` +
      `Hybrid anomaly score: ${combined.toFixed(2)}. Requires human investigator review.`

    const supIds = Array.from(supporting.get(tx.transaction_id) || new Set([tx.transaction_id])).sort().slice(0, 25)
    const acctIds = Array.from(new Set([tx.sender_account, tx.receiver_account])).sort()

    const existing = existingByTx.get(tx.transaction_id)
    if (existing) {
      if (!attachedTxIds.has(tx.transaction_id)) {
        existing.detection_type = dtype
        existing.triggered_indicators = indList
        existing.explanation = explanation
        existing.anomaly_score = tx.anomaly_score
        existing.severity = tx.risk_status
        existing.supporting_transaction_ids = supIds
        existing.detection_metadata = {
          statistical_score: Number(statScore.toFixed(3)),
          contamination,
          large_tx_multiplier: largeMult,
        }
        alertsUpdated++
      }
    } else {
      store.alerts.push({
        id: nextId(store, 'alert'),
        alert_code: `ALT-${shortHex(8)}`,
        transaction_id: tx.transaction_id,
        account_ids: acctIds,
        detection_type: dtype,
        triggered_indicators: indList,
        explanation,
        anomaly_score: tx.anomaly_score,
        severity: tx.risk_status,
        status: 'open',
        supporting_transaction_ids: supIds,
        detection_metadata: {
          statistical_score: Number(statScore.toFixed(3)),
          contamination,
          large_tx_multiplier: largeMult,
        },
        detected_at: nowIso(),
      })
      alertsCreated++
    }
  }

  store.alerts.sort((a, b) => b.anomaly_score - a.anomaly_score)
  syncAccounts(store)
  pushAudit(store, 'detection_run', {
    actor_email: actorEmail,
    actor_type: actorEmail === 'system@finagent.local' ? 'system' : 'user',
    resource_type: 'detection_engine',
    resource_id: 'static_hybrid_v1',
    details: { analyzed_transactions: txs.length, suspicious_transactions: suspCount, alerts_created: alertsCreated, cycles_detected: cycles.length },
  })

  return {
    analyzed_transactions: txs.length,
    suspicious_transactions: suspCount,
    alerts_created: alertsCreated,
    alerts_updated: alertsUpdated,
    circular_patterns_found: cycles.length,
    disclaimer: 'Alerts indicate statistical or pattern-based anomalies for investigation. They are NOT confirmed fraud.',
  }
}

export function evaluateComplianceRules(
  store: StaticStore,
  targetTxIds?: Set<string>,
  targetAccounts?: Set<string>,
  investigationId: number | null = null,
  persist = true
) {
  const rules = store.compliance_rules.filter((r) => r.is_enabled).sort((a, b) => a.rule_code.localeCompare(b.rule_code))
  const scoped = store.transactions.filter((t) => {
    if (targetAccounts && targetAccounts.size > 0) return targetAccounts.has(t.sender_account) || targetAccounts.has(t.receiver_account)
    if (targetTxIds && targetTxIds.size > 0) return targetTxIds.has(t.transaction_id)
    return true
  })
  const { adj } = buildGraph(store.transactions)
  const cycles = findCycles(adj, 6, 20, targetAccounts)

  const results = rules.map((rule) => {
    const cfg = rule.threshold_config || {}
    const matched = new Set<string>()
    let explanation = ''
    const metrics: Record<string, any> = {}

    if (rule.rule_type === 'large_transaction') {
      const thresh = Number(cfg.amount_threshold ?? 300000)
      for (const t of scoped) if (t.amount >= thresh) matched.add(t.transaction_id)
      metrics.threshold = thresh
      explanation = matched.size
        ? `${matched.size} transaction(s) met or exceeded configured threshold INR ${thresh.toLocaleString('en-IN')}.`
        : `No scoped transactions exceeded configured threshold INR ${thresh.toLocaleString('en-IN')}.`
    } else if (rule.rule_type === 'rapid_transfers') {
      const minC = Number(cfg.min_count ?? 3)
      const winM = Number(cfg.window_minutes ?? 15)
      const byS = new Map<string, TxRecord[]>()
      for (const t of scoped) {
        if (!byS.has(t.sender_account)) byS.set(t.sender_account, [])
        byS.get(t.sender_account)!.push(t)
      }
      for (const list of byS.values()) {
        list.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
        for (let i = 0; i < list.length; i++) {
          const t0 = Date.parse(list[i].timestamp)
          const win = list.filter((x) => {
            const dt = (Date.parse(x.timestamp) - t0) / 60000
            return dt >= 0 && dt <= winM
          })
          if (win.length >= minC) for (const x of win) matched.add(x.transaction_id)
        }
      }
      explanation = matched.size
        ? `Detected rapid transfer burst (>= ${minC} outgoing within ${winM} min) across ${matched.size} transaction(s).`
        : `No rapid burst (>= ${minC} outgoing within ${winM} min) found in scope.`
    } else if (rule.rule_type === 'fan_out') {
      const minD = Number(cfg.min_distinct_receivers ?? 4)
      const winH = Number(cfg.window_hours ?? 48)
      const byS = new Map<string, TxRecord[]>()
      for (const t of scoped) {
        if (!byS.has(t.sender_account)) byS.set(t.sender_account, [])
        byS.get(t.sender_account)!.push(t)
      }
      const accts = new Set<string>()
      for (const [acct, list] of byS.entries()) {
        list.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
        for (let i = 0; i < list.length; i++) {
          const t0 = Date.parse(list[i].timestamp)
          const win = list.filter((x) => {
            const h = (Date.parse(x.timestamp) - t0) / 3600000
            return h >= 0 && h <= winH
          })
          if (new Set(win.map((x) => x.receiver_account)).size >= minD) {
            accts.add(acct)
            for (const x of win) matched.add(x.transaction_id)
          }
        }
      }
      explanation = matched.size
        ? `Account(s) ${Array.from(accts).sort().join(', ')} transferred to >= ${minD} distinct accounts within ${winH}h.`
        : `No account transferred to >= ${minD} distinct receivers within ${winH}h.`
    } else if (rule.rule_type === 'circular_movement') {
      const rel = cycles.filter((c) => !targetAccounts || targetAccounts.size === 0 || c.some((a) => targetAccounts.has(a)))
      for (const c of rel) {
        for (let i = 0; i < c.length; i++) {
          const e = adj.get(c[i])?.get(c[(i + 1) % c.length])
          if (e) for (const tid of e.tx_ids) matched.add(tid)
        }
      }
      metrics.cycle_count = rel.length
      explanation = rel.length
        ? `Detected ${rel.length} directed circular transfer cycle(s) involving ${matched.size} transaction(s).`
        : 'No directed circular transfer patterns detected for the accounts in scope.'
    } else if (rule.rule_type === 'high_frequency') {
      const minTx = Number(cfg.min_transactions_24h ?? 5)
      const byS = new Map<string, TxRecord[]>()
      for (const t of scoped) {
        if (!byS.has(t.sender_account)) byS.set(t.sender_account, [])
        byS.get(t.sender_account)!.push(t)
      }
      const accts = new Set<string>()
      for (const [acct, list] of byS.entries()) {
        list.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
        for (let i = 0; i < list.length; i++) {
          const t0 = Date.parse(list[i].timestamp)
          const win = list.filter((x) => {
            const h = (Date.parse(x.timestamp) - t0) / 3600000
            return h >= 0 && h <= 24
          })
          if (win.length >= minTx) {
            accts.add(acct)
            for (const x of win) matched.add(x.transaction_id)
          }
        }
      }
      explanation = matched.size
        ? `Account(s) ${Array.from(accts).sort().join(', ')} reached >= ${minTx} outgoing transfers in 24h.`
        : `No account reached >= ${minTx} outgoing transfers within 24h.`
    } else if (rule.rule_type === 'transaction_splitting') {
      const target = Number(cfg.target_threshold ?? 300000)
      const lo = target * Number(cfg.lower_ratio ?? 0.6)
      const hi = target * Number(cfg.upper_ratio ?? 0.99)
      const minC = Number(cfg.min_count ?? 3)
      const winH = Number(cfg.window_hours ?? 24)
      const byS = new Map<string, TxRecord[]>()
      for (const t of scoped) {
        if (t.amount >= lo && t.amount <= hi) {
          if (!byS.has(t.sender_account)) byS.set(t.sender_account, [])
          byS.get(t.sender_account)!.push(t)
        }
      }
      for (const list of byS.values()) {
        list.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
        for (let i = 0; i < list.length; i++) {
          const t0 = Date.parse(list[i].timestamp)
          const win = list.filter((x) => {
            const h = (Date.parse(x.timestamp) - t0) / 3600000
            return h >= 0 && h <= winH
          })
          if (win.length >= minC) for (const x of win) matched.add(x.transaction_id)
        }
      }
      explanation = matched.size
        ? `Detected repeated transfers inside INR ${lo.toLocaleString('en-IN')}-${hi.toLocaleString('en-IN')} band (${matched.size} transaction(s)) within ${winH}h.`
        : `No repeated splitting pattern detected in INR ${lo.toLocaleString('en-IN')}-${hi.toLocaleString('en-IN')} band.`
    }

    const txIds = Array.from(matched).sort().slice(0, 30)
    const triggered = txIds.length > 0
    if (persist) {
      store.rule_history.unshift({
        id: nextId(store, 'rule_hist'),
        rule_code: rule.rule_code,
        investigation_id: investigationId,
        triggered,
        explanation,
        transaction_ids: txIds,
        metrics,
        executed_at: nowIso(),
      })
    }
    return {
      rule_id: rule.id,
      rule_code: rule.rule_code,
      rule_name: rule.name,
      category: rule.category,
      rule_type: rule.rule_type,
      severity: rule.severity,
      triggered,
      transaction_ids: txIds,
      explanation,
      metrics,
      is_demo_rule: true,
      reference_note: rule.reference_note,
    }
  })

  if (store.rule_history.length > 150) store.rule_history.length = 150
  return results
}

function buildReportPayload(store: StaticStore, inv: any) {
  const version = store.reports.filter((r) => r.investigation_id === inv.id).length + 1
  const reportCode = `RPT-${inv.case_code.replace('CASE-', '')}-V${version}-${shortHex(4)}`
  const alert = inv.alert_id ? store.alerts.find((a) => a.id === inv.alert_id) : null
  const evidence = store.evidence.filter((e) => e.investigation_id === inv.id)
  const txRefs = new Set<string>()
  if (inv.primary_transaction_id) txRefs.add(inv.primary_transaction_id)
  for (const e of evidence) for (const tid of e.source_transaction_ids || []) txRefs.add(tid)
  const txs = store.transactions.filter((t) => txRefs.has(t.transaction_id))
  const acctsSet = new Set<string>(inv.primary_accounts || [])
  for (const t of txs) {
    acctsSet.add(t.sender_account)
    acctsSet.add(t.receiver_account)
  }
  const { adj } = buildGraph(store.transactions)
  const cycles = findCycles(adj, 6, 15, acctsSet)
  const risk = store.risk_assessments.filter((r) => r.investigation_id === inv.id).slice(-1)[0] || null
  const rules = store.rule_history.filter((r) => r.investigation_id === inv.id)
  const findings = store.agent_findings.filter((f) => f.investigation_id === inv.id)
  const decisions = store.decisions.filter((d) => d.investigation_id === inv.id)

  const reportJson = {
    report_code: reportCode,
    version,
    title: `Investigation Report — ${inv.case_code}: ${inv.title}`,
    identification: {
      case_code: inv.case_code,
      title: inv.title,
      status: inv.status,
      priority: inv.priority,
      primary_transaction_id: inv.primary_transaction_id,
      primary_accounts: inv.primary_accounts || [],
      risk_score: inv.risk_score,
      risk_category: inv.risk_category,
      generated_at: nowIso(),
    },
    executive_summary: inv.summary || 'Investigation pending completion of multi-agent analysis.',
    alert_information: alert
      ? {
          alert_code: alert.alert_code,
          detection_type: alert.detection_type,
          severity: alert.severity,
          anomaly_score: alert.anomaly_score,
          triggered_indicators: alert.triggered_indicators,
          explanation: alert.explanation,
        }
      : null,
    suspicious_transactions: txs.slice(0, 20),
    network_analysis: {
      node_count: acctsSet.size,
      edge_count: txs.length,
      cycles: cycles.slice(0, 5),
    },
    agent_findings: findings,
    evidence,
    compliance_results: rules,
    risk_assessment: risk,
    limitations: [
      'Client-side static demonstration dataset on Vercel; no external live banking or KYC feeds connected.',
      'Risk scores are heuristic prioritization indicators, NOT probabilities of criminal activity.',
      'Compliance rule matches reflect configurable demonstration rules, not statutory rulings.',
      ...(risk?.missing_evidence || []),
    ],
    recommended_next_steps: [
      'Verify source transaction records and counterparty documentation.',
      'Review connected account relationships and circular flow paths.',
      'Record final decision by an authorized Financial Investigator or Compliance Reviewer.',
    ],
    human_decisions: decisions,
  }

  const record = {
    id: nextId(store, 'report'),
    report_code: reportCode,
    investigation_id: inv.id,
    version,
    title: reportJson.title,
    report_json: reportJson,
    generated_at: reportJson.identification.generated_at,
  }
  store.reports.unshift(record)
  pushAudit(store, 'report_generated', {
    actor_email: 'system@finagent.local',
    actor_type: 'system',
    investigation_id: inv.id,
    resource_type: 'investigation_report',
    resource_id: reportCode,
    details: { version },
  })
  return record
}

export function runMultiAgentInvestigation(store: StaticStore, inv: any, actorEmail = 'investigator@finagent.ai') {
  store.agent_executions = store.agent_executions.filter((e) => e.investigation_id !== inv.id)
  store.agent_findings = store.agent_findings.filter((f) => f.investigation_id !== inv.id)
  store.evidence = store.evidence.filter((e) => e.investigation_id !== inv.id)
  store.risk_assessments = store.risk_assessments.filter((r) => r.investigation_id !== inv.id)
  store.rule_history = store.rule_history.filter((r) => r.investigation_id !== inv.id)

  inv.status = 'Investigating'
  inv.started_at = nowIso()
  const alert = inv.alert_id ? store.alerts.find((a) => a.id === inv.alert_id) : null
  if (alert) alert.status = 'investigating'

  pushAudit(store, 'investigation_started', {
    actor_email: actorEmail,
    actor_type: 'user',
    investigation_id: inv.id,
    resource_type: 'investigation',
    resource_id: inv.case_code,
    details: { alert_id: inv.alert_id, mode: 'static_client_engine' },
  })

  const primaryTxId = inv.primary_transaction_id || alert?.transaction_id || null
  const primaryAccounts: string[] = inv.primary_accounts?.length ? [...inv.primary_accounts] : alert?.account_ids ? [...alert.account_ids] : []
  inv.primary_accounts = primaryAccounts

  const addExec = (name: string, stage: number, durationMs: number, logs: string[], title: string, summary: string, txIds: string[]) => {
    const t = nowIso()
    const exec = {
      id: nextId(store, 'agent_exec'),
      investigation_id: inv.id,
      agent_name: name,
      execution_stage: stage,
      status: 'completed',
      input_summary: { case_code: inv.case_code, primary_tx: primaryTxId },
      output_summary: { summary },
      error_message: null,
      attempt: 1,
      duration_ms: durationMs,
      logs,
      mode: 'static_deterministic',
      started_at: t,
      completed_at: t,
    }
    store.agent_executions.push(exec)
    store.agent_findings.push({
      id: nextId(store, 'finding'),
      investigation_id: inv.id,
      agent_name: name,
      title,
      summary,
      structured_data: {},
      confidence_note: 'Deterministic analytical output derived strictly from static dataset records',
      source_transaction_ids: txIds.slice(0, 25),
      created_at: t,
    })
  }

  const addEvidence = (type: string, title: string, desc: string, ref: string, txIds: string[], verification = 'verified_record') => {
    const ev = {
      id: nextId(store, 'evidence'),
      evidence_code: `EVD-${shortHex(8)}`,
      investigation_id: inv.id,
      evidence_type: type,
      title,
      source_transaction_ids: txIds,
      description: desc,
      source_reference: ref,
      verification_status: verification,
      is_ai_generated: false,
      metadata_json: {},
      collected_at: nowIso(),
    }
    store.evidence.push(ev)
    return ev
  }

  // Stage 1: Detection Agent
  const detScore = alert?.anomaly_score ?? 0.35
  const detType = alert?.detection_type ?? 'Manual Investigation Review'
  const detTxIds = alert?.supporting_transaction_ids || (primaryTxId ? [primaryTxId] : [])
  const detExplanation = alert?.explanation || `Manual review initiated for ${primaryTxId || primaryAccounts.join(', ')}.`
  addEvidence('detection_rule_match', `Detection Signal: ${detType}`, detExplanation, alert?.alert_code || inv.case_code, detTxIds, 'analytical_derived')
  addExec('Detection Agent', 1, 7, [`Starting Detection Agent (stage 1)`, `Analyzing alert=${inv.alert_id} tx=${primaryTxId}`, `Completed in 7ms`], `Detection: ${detType} (score ${detScore.toFixed(2)})`, detExplanation, detTxIds)

  // Stage 2: Evidence Agent
  const acctSet = new Set(primaryAccounts)
  const seedSet = new Set(detTxIds)
  if (primaryTxId) seedSet.add(primaryTxId)
  const relatedTxs = store.transactions
    .filter((t) => seedSet.has(t.transaction_id) || acctSet.has(t.sender_account) || acctSet.has(t.receiver_account))
    .slice(0, 20)
  const evCodes: string[] = []
  for (const tx of relatedTxs.slice(0, 10)) {
    const ev = addEvidence(
      'source_transaction',
      `Transaction ${tx.transaction_id}: ${tx.sender_account} -> ${tx.receiver_account}`,
      `${tx.currency} ${tx.amount.toLocaleString('en-IN')} via ${tx.channel} (${tx.transaction_type}) at ${tx.timestamp}. Category: ${tx.category}. Location: ${tx.location}.`,
      `transactions:${tx.transaction_id}`,
      [tx.transaction_id]
    )
    evCodes.push(ev.evidence_code)
  }
  for (const aNo of Array.from(acctSet)) {
    const a = store.accounts.find((x) => x.account_number === aNo)
    if (a) {
      const ev = addEvidence(
        'account_history',
        `Account History Summary: ${a.account_number}`,
        `Holder: ${a.holder_name} (${a.account_type}, ${a.institution}). Transactions: ${a.tx_count}. Incoming: INR ${a.total_incoming.toLocaleString('en-IN')}. Outgoing: INR ${a.total_outgoing.toLocaleString('en-IN')}.`,
        `accounts:${a.account_number}`,
        relatedTxs.filter((t) => t.sender_account === aNo || t.receiver_account === aNo).map((t) => t.transaction_id).slice(0, 10)
      )
      evCodes.push(ev.evidence_code)
    }
  }
  addExec('Evidence Agent', 2, 10, [`Starting Evidence Agent (stage 2)`, `Retrieved ${relatedTxs.length} traceable transaction(s)`, `Collected ${evCodes.length} evidence record(s)`], `Collected ${evCodes.length} Verified Evidence Records`, `Collected ${evCodes.length} verified evidence record(s) linked to ${relatedTxs.length} source transaction(s).`, relatedTxs.map((t) => t.transaction_id))

  // Stage 3: Relationship Agent
  const { adj, inAdj } = buildGraph(store.transactions)
  const connected = new Set<string>(acctSet)
  for (const a of acctSet) {
    if (adj.has(a)) for (const n of adj.get(a)!.keys()) connected.add(n)
    if (inAdj.has(a)) for (const n of inAdj.get(a)!) connected.add(n)
  }
  const relCycles = findCycles(adj, 6, 15, acctSet)
  const chainTxIds = new Set<string>()
  for (const c of relCycles) {
    for (let i = 0; i < c.length; i++) {
      const e = adj.get(c[i])?.get(c[(i + 1) % c.length])
      if (e) for (const tid of e.tx_ids) chainTxIds.add(tid)
    }
  }
  addEvidence(
    'network_analysis',
    `Graph Analysis (${connected.size} accounts, ${relCycles.length} cycle(s))`,
    `Analyzed transaction graph around ${Array.from(acctSet).join(', ')}. Detected ${relCycles.length} circular pattern(s).`,
    'graph:directed_transaction_network',
    Array.from(chainTxIds),
    'analytical_derived'
  )
  addExec('Relationship Agent', 3, 14, [`Starting Relationship Agent (stage 3)`, `Connected accounts=${connected.size}, cycles=${relCycles.length}`], `Mapped ${connected.size} Accounts, ${relCycles.length} Cycle(s)`, `Mapped ${connected.size} connected account(s) and detected ${relCycles.length} circular transfer pattern(s).`, Array.from(chainTxIds))

  // Stage 4: Compliance Agent
  const ruleResults = evaluateComplianceRules(store, new Set(relatedTxs.map((t) => t.transaction_id)), acctSet, inv.id, true)
  const triggered = ruleResults.filter((r) => r.triggered)
  for (const r of triggered) {
    addEvidence('compliance_rule_result', `Rule Match: ${r.rule_code} — ${r.rule_name}`, `${r.explanation} [${r.reference_note}]`, `compliance_rules:${r.rule_code}`, r.transaction_ids.slice(0, 10), 'analytical_derived')
  }
  addExec('Compliance Agent', 4, 18, [`Starting Compliance Agent (stage 4)`, `Evaluated ${ruleResults.length} demo rule(s); ${triggered.length} triggered.`], `Compliance: ${triggered.length}/${ruleResults.length} Demo Rules Triggered`, `Evaluated ${ruleResults.length} configurable demonstration rule(s); ${triggered.length} triggered: ${triggered.map((t) => t.rule_code).join(', ') || 'None'}.`, Array.from(new Set(triggered.flatMap((t) => t.transaction_ids))))

  // Stage 5: Risk Analysis Agent
  const anomalyPts = Math.round(detScore * 40 * 10) / 10
  const networkPts = Math.min(30, relCycles.length * 18 + Math.min(8, Math.max(0, connected.size - 2) * 2))
  const rulePts = Math.min(20, Math.round(triggered.length * 5.5 * 10) / 10)
  const evPts = Math.min(10, evCodes.length)
  const totalRisk = Math.min(100, Math.round((anomalyPts + networkPts + rulePts + evPts) * 10) / 10)
  const category = totalRisk >= 78 ? 'Critical' : totalRisk >= 58 ? 'High' : totalRisk >= 35 ? 'Medium' : 'Low'
  const missing = [
    'KYC/beneficial ownership verification documents (not present in static dataset).',
    'External counterparty bank statements and commercial invoice originals.',
    'Customer explanation / purpose-of-payment confirmation from account holder.',
  ]
  const riskObj = {
    investigation_id: inv.id,
    risk_score: totalRisk,
    priority_category: category,
    contributing_factors: [
      { factor: 'Detection Anomaly Score', weight: '40%', contribution: anomalyPts, detail: `Base anomaly score ${detScore.toFixed(2)} (${detType})` },
      { factor: 'Network & Flow Patterns', weight: '30%', contribution: networkPts, detail: `${relCycles.length} cycle(s), ${connected.size} connected account(s)` },
      { factor: 'Configured Rule Matches', weight: '20%', contribution: rulePts, detail: `${triggered.length} of ${ruleResults.length} demo rules triggered` },
      { factor: 'Evidence Coverage', weight: '10%', contribution: evPts, detail: `${evCodes.length} verified record(s) linked` },
    ],
    supporting_evidence_codes: evCodes.slice(0, 12),
    missing_evidence: missing,
    conflicting_evidence: [],
    explanation: `Weighted risk indicator score: ${totalRisk}/100 (${category} priority). Heuristic prioritization only — NOT a calibrated probability of fraud.`,
    scoring_methodology: 'Weighted multi-factor heuristic indicator (0-100). Not a calibrated probability of fraud or criminal activity.',
    assessed_at: nowIso(),
  }
  store.risk_assessments.push(riskObj)
  inv.risk_score = totalRisk
  inv.risk_category = category
  inv.priority = category.toLowerCase()
  addExec('Risk Analysis Agent', 5, 8, [`Starting Risk Analysis Agent (stage 5)`, `Computed risk score ${totalRisk}/100 (${category})`], `Risk Indicator: ${totalRisk}/100 (${category} Priority)`, riskObj.explanation, relatedTxs.map((t) => t.transaction_id).slice(0, 12))

  // Stage 6: Report Agent
  const execSummary =
    `Case ${inv.case_code} examined ${primaryTxId || primaryAccounts.join(', ')} following '${detType}'. ` +
    `The six-agent pipeline collected ${evCodes.length} traceable evidence record(s), mapped ${connected.size} connected account(s) ` +
    `(${relCycles.length} circular cycle(s)), and triggered ${triggered.length}/${ruleResults.length} configurable demonstration rule(s). ` +
    `Composite risk indicator: ${totalRisk}/100 (${category} priority). Findings represent explainable decision support; an authorized human investigator retains final decision authority.`
  inv.summary = execSummary
  inv.status = 'Awaiting Review'
  inv.completed_at = nowIso()
  addExec('Report Agent', 6, 6, [`Starting Report Agent (stage 6)`, `Synthesized executive report and transitioned case to 'Awaiting Review'.`], `Investigation Summary Ready (${category} Priority)`, execSummary, relatedTxs.map((t) => t.transaction_id).slice(0, 12))

  pushAudit(store, 'agent_workflow_completed', {
    actor_type: 'agent',
    investigation_id: inv.id,
    resource_type: 'investigation',
    resource_id: inv.case_code,
    details: { agents_executed: 6, risk_score: totalRisk, risk_category: category },
  })
  buildReportPayload(store, inv)
}

function createInitialStore(): StaticStore {
  const store: StaticStore = {
    users: DEFAULT_USERS.map((u) => ({ ...u })),
    transactions: (rawTransactionsJson as RawTransaction[]).map((r, idx) => ({
      ...r,
      id: idx + 1,
      risk_status: 'normal',
      anomaly_score: 0,
      is_suspicious: false,
      import_batch_id: null,
    })),
    accounts: [],
    alerts: [],
    investigations: [],
    agent_executions: [],
    agent_findings: [],
    evidence: [],
    compliance_rules: DEFAULT_COMPLIANCE_RULES.map((r) => ({ ...r, threshold_config: { ...r.threshold_config } })),
    rule_history: [],
    risk_assessments: [],
    reports: [],
    decisions: [],
    audit_logs: [],
    next_ids: {
      user: 4,
      tx: 1000,
      alert: 1,
      investigation: 1,
      agent_exec: 1,
      finding: 1,
      evidence: 1,
      rule: 7,
      rule_hist: 1,
      report: 1,
      decision: 1,
      audit: 1,
    },
  }

  pushAudit(store, 'transactions_imported', {
    actor_type: 'system',
    resource_type: 'dataset',
    resource_id: 'static_synthetic_seed',
    details: { imported: store.transactions.length, source: 'vercel_static_bundle' },
  })
  runDetectionInternal(store, {}, 'system@finagent.local')

  // Seed one completed demonstration investigation so Cases, Evidence, Reports & Dashboard shine immediately on Vercel
  const circAlert = store.alerts.find((a) => a.detection_type.toLowerCase().includes('circular')) || store.alerts[0]
  if (circAlert) {
    const inv = {
      id: nextId(store, 'investigation'),
      case_code: 'CASE-DEMO01',
      title: `${circAlert.detection_type} — ${circAlert.transaction_id}`,
      description: circAlert.explanation,
      alert_id: circAlert.id,
      primary_transaction_id: circAlert.transaction_id,
      primary_accounts: [...circAlert.account_ids],
      status: 'New',
      priority: circAlert.severity,
      assigned_to_id: 2,
      created_by_id: 2,
      summary: '',
      risk_score: null,
      risk_category: null,
      started_at: null,
      completed_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    }
    store.investigations.push(inv)
    runMultiAgentInvestigation(store, inv, 'investigator@finagent.ai')
  }

  return store
}

let memoryStore: StaticStore | null = null

export function loadStore(): StaticStore {
  if (memoryStore) return memoryStore
  try {
    const saved = localStorage.getItem(STORE_KEY)
    if (saved) {
      memoryStore = JSON.parse(saved) as StaticStore
      return memoryStore
    }
  } catch {
    // ignore corrupted storage
  }
  memoryStore = createInitialStore()
  saveStore(memoryStore)
  return memoryStore
}

export function saveStore(store: StaticStore): void {
  memoryStore = store
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store))
  } catch {
    // ignore quota issues
  }
}

export function getActiveUser(store: StaticStore): StaticUserRecord {
  try {
    const raw = localStorage.getItem('finagent_user')
    if (raw) {
      const parsed = JSON.parse(raw)
      const found = store.users.find((u) => u.email === parsed.email)
      if (found) return found
    }
  } catch {
    // fallback
  }
  return store.users[1] || store.users[0]
}

export function toPublicUser(u: StaticUserRecord) {
  return {
    id: u.id,
    email: u.email,
    full_name: u.full_name,
    role_name: u.role_name,
    permissions: ROLE_PERMISSIONS[u.role_name] || [],
    department: u.department,
    is_active: u.is_active,
    created_at: u.created_at,
  }
}

export function parseCsvText(csvText: string, filename: string, store: StaticStore, previewOnly: boolean) {
  if (!filename.toLowerCase().endsWith('.csv')) {
    throw new Error('Invalid file format. Only .csv files are supported.')
  }
  const rawLines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (rawLines.length < 2) throw new Error('CSV file must contain a header row and at least one transaction row.')

  const splitLine = (line: string) => {
    const result: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') inQuotes = !inQuotes
      else if (ch === ',' && !inQuotes) {
        result.push(cur.trim())
        cur = ''
      } else cur += ch
    }
    result.push(cur.trim())
    return result
  }

  const headers = splitLine(rawLines[0]).map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'))
  const req = ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount']
  const missing = req.filter((c) => !headers.includes(c))
  if (missing.length > 0) throw new Error(`Missing required column(s): ${missing.join(', ')}`)

  const existingIds = new Set(store.transactions.map((t) => t.transaction_id))
  const seenInFile = new Set<string>()
  const valid: TxRecord[] = []
  const errors: any[] = []
  let duplicates = 0

  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitLine(rawLines[i])
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => (row[h] = cols[idx] ?? ''))
    const rowErrs: string[] = []
    const txId = (row.transaction_id || '').trim()
    if (!txId) rowErrs.push('Missing transaction_id')
    else if (existingIds.has(txId) || seenInFile.has(txId)) {
      duplicates++
      errors.push({ row: i + 1, transaction_id: txId, error: 'Duplicate transaction_id skipped', type: 'duplicate' })
      continue
    }
    const sender = (row.sender_account || '').trim()
    const receiver = (row.receiver_account || '').trim()
    if (!sender) rowErrs.push('Missing sender_account')
    if (!receiver) rowErrs.push('Missing receiver_account')
    if (sender && receiver && sender === receiver) rowErrs.push('sender_account and receiver_account cannot be identical')
    const amount = Number(String(row.amount || '').replace(/,/g, ''))
    if (!Number.isFinite(amount) || amount <= 0) rowErrs.push(`Invalid amount '${row.amount}'`)
    const tsMs = Date.parse(row.timestamp || '')
    if (Number.isNaN(tsMs)) rowErrs.push(`Invalid timestamp '${row.timestamp}'`)

    if (rowErrs.length > 0) {
      errors.push({ row: i + 1, transaction_id: txId || 'N/A', error: rowErrs.join('; '), type: 'validation' })
      continue
    }
    seenInFile.add(txId)
    valid.push({
      id: nextId(store, 'tx'),
      transaction_id: txId,
      timestamp: new Date(tsMs).toISOString(),
      sender_account: sender,
      receiver_account: receiver,
      amount: Math.round(amount * 100) / 100,
      currency: (row.currency || 'INR').toUpperCase().slice(0, 10),
      transaction_type: (row.transaction_type || 'transfer').toLowerCase(),
      channel: (row.channel || 'digital_payment').toLowerCase(),
      category: (row.category || 'general').toLowerCase(),
      location: row.location || 'Unspecified',
      description: row.description || 'Imported CSV transaction',
      risk_status: 'normal',
      anomaly_score: 0,
      is_suspicious: false,
      import_batch_id: null,
    })
  }

  const batchCode = `BATCH-${shortHex(8)}`
  if (!previewOnly && valid.length > 0) {
    store.transactions.push(...valid)
    syncAccounts(store)
    pushAudit(store, 'csv_uploaded', {
      actor_email: getActiveUser(store).email,
      actor_type: 'user',
      resource_type: 'import_batch',
      resource_id: batchCode,
      details: { filename, total_rows: rawLines.length - 1, imported_rows: valid.length, duplicates },
    })
    saveStore(store)
  }

  return {
    filename,
    batch_code: batchCode,
    total_rows: rawLines.length - 1,
    valid_rows: valid.length,
    imported_rows: previewOnly ? 0 : valid.length,
    duplicate_rows: duplicates,
    invalid_rows: errors.filter((e) => e.type === 'validation').length,
    preview: valid.slice(0, 20),
    errors: errors.slice(0, 40),
    preview_only: previewOnly,
  }
}

export { buildGraph, findCycles, connectedComponentsCount, buildReportPayload, buildInvestigationPdfBlob, nowIso, shortHex, nextId, pushAudit }
