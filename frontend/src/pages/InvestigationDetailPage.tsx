import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Download,
  FileText,
  Network,
  Play,
  Scale,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react'
import { api } from '../lib/api'
import { extractErrorMessage, formatDateTime } from '../lib/utils'
import { DisclaimerBanner, SeverityBadge, StatusBadge } from '../components/Badges'
import { useAuth } from '../context/AuthContext'

export const InvestigationDetailPage: React.FC = () => {
  const { id } = useParams()
  const { hasRole } = useAuth()
  const canRun = hasRole('Administrator', 'Financial Investigator')

  const [detail, setDetail] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const [activeTab, setActiveTab] = useState<'agents' | 'evidence' | 'risk' | 'compliance' | 'decisions'>('agents')
  const [decision, setDecision] = useState('approve')
  const [comment, setComment] = useState('')
  const [submittingDecision, setSubmittingDecision] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get(`/api/investigations/${id}`)
      setDetail(res.data)
    } catch (e) {
      setErr(extractErrorMessage(e, 'Could not load investigation.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [id])

  const runAgents = async () => {
    setRunning(true)
    setErr('')
    setMsg('')
    try {
      const res = await api.post(`/api/investigations/${id}/start`)
      setDetail(res.data)
      setMsg('All six LangGraph agents completed successfully and generated the updated report.')
    } catch (e) {
      setErr(extractErrorMessage(e, 'Agent workflow failed.'))
    } finally {
      setRunning(false)
    }
  }

  const downloadPdf = async () => {
    setGeneratingPdf(true)
    try {
      await api.post(`/api/investigations/${id}/report`)
      const resp = await api.get(`/api/investigations/${id}/report/pdf`, { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${detail?.investigation?.case_code || 'report'}.pdf`
      a.click()
      window.URL.revokeObjectURL(url)
      await load()
    } catch (e) {
      setErr(extractErrorMessage(e, 'Could not download PDF report.'))
    } finally {
      setGeneratingPdf(false)
    }
  }

  const submitDecision = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittingDecision(true)
    setErr('')
    setMsg('')
    try {
      const res = await api.post(`/api/investigations/${id}/decision`, { decision, comments: comment })
      setMsg(`Decision '${res.data.decision}' recorded. Status changed: ${res.data.previous_status} -> ${res.data.new_status}.`)
      setComment('')
      await load()
    } catch (e) {
      setErr(extractErrorMessage(e, 'Failed to record decision.'))
    } finally {
      setSubmittingDecision(false)
    }
  }

  if (loading) return <div className="p-10 text-center text-sm text-slate-400">Loading case workspace...</div>
  if (!detail) return <div className="p-10 text-center text-sm text-rose-600">{err || 'Investigation not found.'}</div>

  const inv = detail.investigation
  const risk = detail.risk_assessment
  const primaryAccount = inv.primary_accounts?.[0] || ''

  return (
    <div className="space-y-6">
      <div>
        <Link to="/investigations" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Cases
        </Link>
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-sm font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                {inv.case_code}
              </span>
              <StatusBadge value={inv.status} />
              <SeverityBadge value={inv.priority} />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-2">{inv.title}</h1>
            <p className="text-xs text-slate-500 mt-1">
              Primary Tx: <span className="font-mono">{inv.primary_transaction_id || '—'}</span> •
              Accounts: <span className="font-mono">{(inv.primary_accounts || []).join(', ') || '—'}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {primaryAccount && (
              <Link to={`/network?account=${encodeURIComponent(primaryAccount)}`} className="btn-secondary text-xs">
                <Network className="w-3.5 h-3.5" /> Open Graph
              </Link>
            )}
            <button onClick={downloadPdf} disabled={generatingPdf} className="btn-secondary text-xs">
              <Download className="w-3.5 h-3.5" /> {generatingPdf ? 'Generating PDF...' : 'Download PDF Report'}
            </button>
            {canRun && (
              <button onClick={runAgents} disabled={running} className="btn-primary text-xs">
                <Play className="w-3.5 h-3.5" /> {running ? 'Running 6 Agents...' : detail.agent_executions?.length ? 'Re-run AI Agents' : 'Start Agent Investigation'}
              </button>
            )}
          </div>
        </div>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{err}</div>}

      {/* Summary Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="card p-5 lg:col-span-3 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Executive Summary</div>
          <p className="text-sm text-slate-700 leading-relaxed">
            {inv.summary || inv.description || 'Click "Start Agent Investigation" to execute the six specialized LangGraph agents.'}
          </p>
        </div>
        <div className="rounded-xl p-5 flex flex-col justify-between bg-[#17645F] text-white border border-[#104945] shadow-md">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#CDE1DD]">Risk Indicator Score</div>
          <div className="my-2">
            <span className="text-4xl font-bold text-white">{inv.risk_score ?? '—'}</span>
            <span className="text-sm text-[#CDE1DD]"> / 100</span>
          </div>
          <div className="text-xs text-[#FFD2C6] font-medium">
            {inv.risk_category ? `${inv.risk_category} Priority — Heuristic (Not Fraud Prob.)` : 'Pending Risk Agent'}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {[
          { id: 'agents', label: `Agent Pipeline (${detail.agent_executions?.length || 0})`, icon: Bot },
          { id: 'evidence', label: `Evidence (${detail.evidence?.length || 0})`, icon: ShieldCheck },
          { id: 'risk', label: 'Risk Analysis', icon: FileText },
          { id: 'compliance', label: `Demo Rules (${detail.compliance_results?.length || 0})`, icon: Scale },
          { id: 'decisions', label: `Human Review (${detail.decisions?.length || 0})`, icon: CheckCircle2 },
        ].map(({ id: tabId, label, icon: Icon }) => (
          <button
            key={tabId}
            onClick={() => setActiveTab(tabId as any)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === tabId
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {detail.agent_executions?.length === 0 ? (
            <div className="card p-8 md:col-span-2 text-center text-sm text-slate-500">
              No agents have executed yet for this case. Click <b>Start Agent Investigation</b> above to launch the LangGraph workflow.
            </div>
          ) : (
            detail.agent_executions.map((exec: any) => {
              const finding = detail.agent_findings?.find((f: any) => f.agent_name === exec.agent_name)
              return (
                <div key={exec.id} className="card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                        Stage {exec.execution_stage} • {exec.mode}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{exec.agent_name}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-400">{exec.duration_ms}ms</span>
                      <StatusBadge value={exec.status} />
                    </div>
                  </div>
                  {finding && (
                    <div className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 leading-relaxed">
                      <div className="font-semibold text-slate-900 mb-1">{finding.title}</div>
                      {finding.summary}
                    </div>
                  )}
                  <div className="bg-[#0F172A] text-slate-200 rounded-lg p-3 font-mono text-[10.5px] space-y-1 max-h-28 overflow-y-auto">
                    {(exec.logs || []).map((line: string, i: number) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {activeTab === 'evidence' && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 text-xs text-slate-500">
            Every evidence record links directly to database source references and transaction identifiers.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Evidence ID</th>
                  <th className="th">Type</th>
                  <th className="th">Title & Description</th>
                  <th className="th">Source Tx IDs</th>
                  <th className="th">Verification</th>
                </tr>
              </thead>
              <tbody>
                {(detail.evidence || []).map((e: any) => (
                  <tr key={e.id} className="hover:bg-slate-50/70">
                    <td className="td font-mono text-xs font-bold text-slate-900 whitespace-nowrap">{e.evidence_code}</td>
                    <td className="td text-xs text-slate-600 whitespace-nowrap">{e.evidence_type.replace(/_/g, ' ')}</td>
                    <td className="td text-xs">
                      <div className="font-semibold text-slate-900">{e.title}</div>
                      <div className="text-slate-500 mt-0.5 leading-relaxed">{e.description}</div>
                    </td>
                    <td className="td font-mono text-[11px] text-blue-700">{(e.source_transaction_ids || []).slice(0, 5).join(', ') || '—'}</td>
                    <td className="td"><StatusBadge value={e.verification_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'risk' && (
        <div className="space-y-4">
          {!risk ? (
            <div className="card p-8 text-center text-sm text-slate-500">Run the AI agents to generate the explainable risk assessment.</div>
          ) : (
            <>
              <DisclaimerBanner text={risk.scoring_methodology} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="card p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Contributing Risk Factors</h3>
                  {(risk.contributing_factors || []).map((f: any) => (
                    <div key={f.factor} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">{f.factor} ({f.weight})</span>
                        <span className="font-mono font-bold text-blue-700">+{f.contribution} pts</span>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.min(100, (f.contribution / 40) * 100)}%` }} />
                      </div>
                      <div className="text-[11px] text-slate-500">{f.detail}</div>
                    </div>
                  ))}
                </div>
                <div className="card p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2">Missing Evidence & Limitations</h3>
                    <ul className="list-disc list-inside text-xs text-slate-600 space-y-1.5">
                      {(risk.missing_evidence || []).map((m: string, i: number) => <li key={i}>{m}</li>)}
                    </ul>
                  </div>
                  {risk.conflicting_evidence?.length > 0 && (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <b>Conflicting Indicators:</b>
                      <ul className="list-disc list-inside mt-1 space-y-1">
                        {risk.conflicting_evidence.map((c: string, i: number) => <li key={i}>{c}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'compliance' && (
        <div className="space-y-3">
          <DisclaimerBanner
            tone="amber"
            text="All rules below are configurable demonstration investigation rules — NOT official statutory citations or legal determinations."
          />
          <div className="card overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Rule Code</th>
                  <th className="th">Result</th>
                  <th className="th">Explanation</th>
                  <th className="th">Referenced Txs</th>
                </tr>
              </thead>
              <tbody>
                {(detail.compliance_results || []).map((r: any, idx: number) => (
                  <tr key={idx}>
                    <td className="td font-mono text-xs font-bold">{r.rule_code}</td>
                    <td className="td">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${r.triggered ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                        {r.triggered ? 'Triggered' : 'Clear'}
                      </span>
                    </td>
                    <td className="td text-xs text-slate-600">{r.explanation}</td>
                    <td className="td font-mono text-[11px] text-blue-700">{(r.transaction_ids || []).slice(0, 4).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'decisions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={submitDecision} className="card p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Record Human Investigator Decision</h3>
            <p className="text-xs text-slate-500">AI agents provide recommendations only. Authorized human reviewers hold final authority.</p>
            <div>
              <label className="label">Action / Decision</label>
              <select className="input" value={decision} onChange={(e) => setDecision(e.target.value)}>
                <option value="approve">Approve Recommendation</option>
                <option value="escalate">Escalate Investigation</option>
                <option value="request_more_evidence">Request More Evidence</option>
                <option value="reject">Reject / Dismiss Alert</option>
                <option value="close">Close Case</option>
                <option value="comment">Add Investigator Comment</option>
              </select>
            </div>
            <div>
              <label className="label">Justification / Review Comments</label>
              <textarea
                className="input h-28"
                required
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Document reasoning, evidence reviewed, and instructions for next steps..."
              />
            </div>
            <button type="submit" disabled={submittingDecision} className="btn-navy w-full">
              {submittingDecision ? 'Saving Decision...' : 'Submit Decision & Update Audit Log'}
            </button>
          </form>

          <div className="card p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Decision History</h3>
            {(detail.decisions || []).length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">No human decisions recorded yet.</div>
            ) : (
              detail.decisions.map((d: any) => (
                <div key={d.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-indigo-700">{d.decision.replace(/_/g, ' ')}</span>
                    <span className="text-[11px] text-slate-400">{formatDateTime(d.decided_at)}</span>
                  </div>
                  <div className="text-slate-700">{d.comments}</div>
                  <div className="text-[11px] text-slate-500">
                    By {d.reviewer} • {d.previous_status} → <b>{d.new_status}</b>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
