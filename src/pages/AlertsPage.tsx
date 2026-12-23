import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Play, Sparkles, SlidersHorizontal, ArrowRight } from 'lucide-react'
import { api } from '../lib/api'
import { extractErrorMessage, formatDateTime } from '../lib/utils'
import { DisclaimerBanner, SeverityBadge, StatusBadge } from '../components/Badges'
import { useAuth } from '../context/AuthContext'

export const AlertsPage: React.FC = () => {
  const navigate = useNavigate()
  const { hasRole } = useAuth()
  const canRun = hasRole('Administrator', 'Financial Investigator')

  const [alerts, setAlerts] = useState<any[]>([])
  const [severity, setSeverity] = useState('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [demoRunning, setDemoRunning] = useState(false)
  const [startingAlertId, setStartingAlertId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [showThresholds, setShowThresholds] = useState(false)

  const [thresholds, setThresholds] = useState({
    contamination: 0.12,
    large_tx_multiplier: 3.5,
    rapid_window_minutes: 15,
    rapid_tx_count: 3,
    split_window_hours: 24,
    split_min_count: 3,
  })

  const loadAlerts = async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (severity !== 'all') params.severity = severity
      if (search.trim()) params.search = search.trim()
      const res = await api.get('/api/alerts', { params })
      setAlerts(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAlerts()
  }, [severity])

  const runDetection = async () => {
    setRunning(true)
    setMessage('')
    setError('')
    try {
      const res = await api.post('/api/detection/run', thresholds)
      setMessage(
        `Analyzed ${res.data.analyzed_transactions} transactions. Found ${res.data.suspicious_transactions} suspicious, created ${res.data.alerts_created} new alerts, detected ${res.data.circular_patterns_found} circular cycle(s).`
      )
      await loadAlerts()
    } catch (err) {
      setError(extractErrorMessage(err, 'Detection run failed.'))
    } finally {
      setRunning(false)
    }
  }

  const runFullDemo = async () => {
    setDemoRunning(true)
    setMessage('')
    setError('')
    try {
      const res = await api.post('/api/demo/run-full-workflow')
      navigate(`/investigations/${res.data.investigation_id}`)
    } catch (err) {
      setError(extractErrorMessage(err, 'One-click demo failed.'))
    } finally {
      setDemoRunning(false)
    }
  }

  const startCaseAndInvestigate = async (alert: any) => {
    setStartingAlertId(alert.id)
    setError('')
    try {
      const created = await api.post('/api/investigations', { alert_id: alert.id })
      const invId = created.data.id
      await api.post(`/api/investigations/${invId}/start`)
      navigate(`/investigations/${invId}`)
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not initiate multi-agent investigation.'))
    } finally {
      setStartingAlertId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Alerts & Suspicious Detection</h1>
          <p className="text-sm text-slate-500 mt-1">
            Hybrid engine combining account-baseline rules, statistical outliers, Isolation Forest ML, and NetworkX cycle detection.
          </p>
        </div>
        {canRun && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setShowThresholds(!showThresholds)} className="btn-secondary text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5" /> Thresholds
            </button>
            <button onClick={runDetection} disabled={running} className="btn-primary text-xs">
              <Play className="w-3.5 h-3.5" /> {running ? 'Analyzing...' : 'Run Detection Engine'}
            </button>
            <button onClick={runFullDemo} disabled={demoRunning} className="btn-navy text-xs">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" /> {demoRunning ? 'Running 6-Agent Demo...' : 'One-Click Full Demo'}
            </button>
          </div>
        )}
      </div>

      <DisclaimerBanner
        tone="amber"
        text="Important: Alerts highlight suspicious statistical or pattern-based indicators for triage. They do NOT represent confirmed fraud or criminal activity."
      />

      {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{message}</div>}
      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

      {showThresholds && (
        <div className="card p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {Object.entries(thresholds).map(([k, v]) => (
            <div key={k}>
              <label className="label text-[10.5px]">{k.replace(/_/g, ' ')}</label>
              <input
                type="number"
                step={k === 'contamination' || k === 'large_tx_multiplier' ? '0.01' : '1'}
                className="input text-xs"
                value={v}
                onChange={(e) => setThresholds({ ...thresholds, [k]: Number(e.target.value) })}
              />
            </div>
          ))}
        </div>
      )}

      {/* Filter Bar */}
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          placeholder="Search alert, TXN-ID, or pattern..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadAlerts()}
        />
        <select className="input w-auto" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="all">All Severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <button onClick={loadAlerts} className="btn-secondary text-xs">Apply</button>
        <span className="ml-auto text-xs text-slate-500">{alerts.length} alert(s)</span>
      </div>

      {/* Alert Cards */}
      <div className="space-y-3">
        {loading ? (
          <div className="card p-8 text-center text-sm text-slate-400">Loading alerts...</div>
        ) : alerts.length === 0 ? (
          <div className="card p-10 text-center">
            <AlertTriangle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-800">No alerts match your filter</div>
            <p className="text-xs text-slate-500 mt-1">Run the Detection Engine or One-Click Full Demo to generate alerts from transaction records.</p>
          </div>
        ) : (
          alerts.map((a) => (
            <div key={a.id} className="card p-5 hover:border-blue-300 transition-colors">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">{a.alert_code}</span>
                    <SeverityBadge value={a.severity} />
                    <StatusBadge value={a.status} />
                    <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                      {a.detection_type}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">{a.transaction_id}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{a.explanation}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(a.triggered_indicators || []).map((ind: string) => (
                      <span key={ind} className="text-[10.5px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                        {ind.replace(/_/g, ' ')}
                      </span>
                    ))}
                    <span className="text-[10.5px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-mono">
                      Accounts: {(a.account_ids || []).join(', ')}
                    </span>
                    <span className="text-[10.5px] text-slate-400 self-center ml-1">
                      {formatDateTime(a.detected_at)}
                    </span>
                  </div>
                </div>

                <div className="flex lg:flex-col items-center lg:items-end gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-[10.5px] uppercase tracking-wide text-slate-400 font-semibold">Anomaly Score</div>
                    <div className="text-xl font-bold text-slate-900">{Math.round(a.anomaly_score * 100)}<span className="text-xs font-normal text-slate-400">/100</span></div>
                  </div>
                  {canRun && (
                    <button
                      onClick={() => startCaseAndInvestigate(a)}
                      disabled={startingAlertId === a.id}
                      className="btn-primary text-xs whitespace-nowrap"
                    >
                      {startingAlertId === a.id ? 'Running 6 Agents...' : 'Investigate with AI'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
