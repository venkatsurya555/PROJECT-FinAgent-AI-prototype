import React, { useEffect, useState } from 'react'
import { Play, Plus, X, CheckCircle2 } from 'lucide-react'
import { api } from '../lib/api'
import { extractErrorMessage, formatDateTime } from '../lib/utils'
import { DisclaimerBanner, SeverityBadge } from '../components/Badges'
import { useAuth } from '../context/AuthContext'

export const CompliancePage: React.FC = () => {
  const { hasRole } = useAuth()
  const canManage = hasRole('Administrator', 'Compliance Reviewer')

  const [rules, setRules] = useState<any[]>([])
  const [evalResults, setEvalResults] = useState<any[] | null>(null)
  const [history, setHistory] = useState<any[]>([])
  const [evaluating, setEvaluating] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  const [newRule, setNewRule] = useState({
    rule_code: 'DEMO-RULE-007',
    name: '',
    description: '',
    rule_type: 'large_transaction',
    severity: 'high',
    threshold_json: '{"amount_threshold": 500000}',
  })

  const load = async () => {
    const [rRes, hRes] = await Promise.all([api.get('/api/compliance/rules'), api.get('/api/compliance/history')])
    setRules(rRes.data)
    setHistory(hRes.data)
  }

  useEffect(() => {
    load()
  }, [])

  const toggleRule = async (rule: any) => {
    try {
      await api.patch(`/api/compliance/rules/${rule.id}`, { is_enabled: !rule.is_enabled })
      await load()
    } catch (e) {
      setErr(extractErrorMessage(e, 'Could not update rule.'))
    }
  }

  const runEval = async () => {
    setEvaluating(true)
    setErr('')
    try {
      const res = await api.post('/api/compliance/evaluate')
      setEvalResults(res.data.results)
      setMsg(`Evaluated ${res.data.results.length} configurable demonstration rule(s).`)
      await load()
    } catch (e) {
      setErr(extractErrorMessage(e, 'Evaluation failed.'))
    } finally {
      setEvaluating(false)
    }
  }

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    try {
      const cfg = JSON.parse(newRule.threshold_json)
      await api.post('/api/compliance/rules', {
        rule_code: newRule.rule_code,
        name: newRule.name,
        description: newRule.description,
        rule_type: newRule.rule_type,
        severity: newRule.severity,
        threshold_config: cfg,
      })
      setShowCreate(false)
      setMsg(`Created demonstration rule ${newRule.rule_code}.`)
      await load()
    } catch (error) {
      setErr(extractErrorMessage(error, 'Invalid rule payload or JSON threshold config.'))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Compliance Intelligence Rules</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage configurable investigation rules, thresholds, evaluations, and historical rule execution results.
          </p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <button onClick={() => setShowCreate(true)} className="btn-secondary text-xs">
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          )}
          <button onClick={runEval} disabled={evaluating} className="btn-primary text-xs">
            <Play className="w-3.5 h-3.5" /> {evaluating ? 'Evaluating...' : 'Evaluate Enabled Rules'}
          </button>
        </div>
      </div>

      <DisclaimerBanner
        tone="amber"
        text="Configurable Demonstration Rules Only: Rules listed here are illustrative internal triage thresholds — NOT official statutory obligations, regulatory citations, or legal compliance determinations."
      />

      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">{err}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rules.map((r) => (
          <div key={r.id} className="card p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-blue-700">{r.rule_code}</span>
                  <SeverityBadge value={r.severity} />
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">Demo Rule</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 mt-1">{r.name}</h3>
              </div>
              {canManage && (
                <button
                  onClick={() => toggleRule(r)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    r.is_enabled ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-300'
                  }`}
                >
                  {r.is_enabled ? 'Enabled' : 'Disabled'}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
            <pre className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre-wrap break-words">
              {JSON.stringify(r.threshold_config, null, 2)}
            </pre>
            <div className="text-[11px] text-slate-400 italic">{r.reference_note}</div>
          </div>
        ))}
      </div>

      {evalResults && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 font-semibold text-sm text-slate-900">Latest Evaluation Results</div>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Rule</th>
                <th className="th">Status</th>
                <th className="th">Explanation</th>
                <th className="th">Matched Txs</th>
              </tr>
            </thead>
            <tbody>
              {evalResults.map((er) => (
                <tr key={er.rule_code}>
                  <td className="td font-mono text-xs font-bold">{er.rule_code}</td>
                  <td className="td">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${er.triggered ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                      {er.triggered ? 'Triggered' : 'Clear'}
                    </span>
                  </td>
                  <td className="td text-xs text-slate-600">{er.explanation}</td>
                  <td className="td font-mono text-[11px] text-blue-700">{(er.transaction_ids || []).slice(0, 5).join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 font-semibold text-sm text-slate-900">Rule Execution History</div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Rule</th>
                <th className="th">Triggered</th>
                <th className="th">Explanation</th>
                <th className="th">Executed At</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 20).map((h) => (
                <tr key={h.id}>
                  <td className="td font-mono text-xs">{h.rule_code}</td>
                  <td className="td text-xs font-semibold">{h.triggered ? <span className="text-rose-600">Yes</span> : <span className="text-emerald-600">No</span>}</td>
                  <td className="td text-xs text-slate-600">{h.explanation}</td>
                  <td className="td text-xs text-slate-400 whitespace-nowrap">{formatDateTime(h.executed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setShowCreate(false)}>
          <form onSubmit={createRule} className="card max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-slate-900">New Configurable Investigation Rule</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Rule Code</label><input className="input font-mono" required value={newRule.rule_code} onChange={(e) => setNewRule({ ...newRule, rule_code: e.target.value })} /></div>
              <div>
                <label className="label">Severity</label>
                <select className="input" value={newRule.severity} onChange={(e) => setNewRule({ ...newRule, severity: e.target.value })}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>
            <div><label className="label">Name</label><input className="input" required value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} /></div>
            <div>
              <label className="label">Rule Type</label>
              <select className="input" value={newRule.rule_type} onChange={(e) => setNewRule({ ...newRule, rule_type: e.target.value })}>
                <option value="large_transaction">large_transaction</option>
                <option value="rapid_transfers">rapid_transfers</option>
                <option value="fan_out">fan_out</option>
                <option value="circular_movement">circular_movement</option>
                <option value="high_frequency">high_frequency</option>
                <option value="transaction_splitting">transaction_splitting</option>
              </select>
            </div>
            <div><label className="label">Description</label><textarea className="input h-16" required value={newRule.description} onChange={(e) => setNewRule({ ...newRule, description: e.target.value })} /></div>
            <div><label className="label">Threshold Config (JSON)</label><input className="input font-mono text-xs" required value={newRule.threshold_json} onChange={(e) => setNewRule({ ...newRule, threshold_json: e.target.value })} /></div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">Create Rule</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
