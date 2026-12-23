import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Database,
  FileText,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../lib/api'
import { formatDateTime, formatINR, formatShortDate } from '../lib/utils'
import { DisclaimerBanner, SeverityBadge, StatusBadge } from '../components/Badges'

const PIE_COLORS = ['#17645F', '#FF6845']
const RISK_COLORS: Record<string, string> = {
  Normal: '#17645F',
  Low: '#2E8B84',
  Medium: '#E8A838',
  High: '#FF865E',
  Critical: '#FF6845',
}

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (startDate) params.start_date = `${startDate}T00:00:00Z`
      if (endDate) params.end_date = `${endDate}T23:59:59Z`
      const res = await api.get('/api/dashboard', { params })
      setData(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const s = data?.summary || {}
  const kpis = [
    { label: 'Transactions Analyzed', value: s.total_transactions ?? 0, sub: formatINR(s.total_volume), icon: Database, color: 'text-blue-600 bg-blue-50' },
    { label: 'Suspicious Detected', value: s.suspicious_transactions ?? 0, sub: `${s.normal_transactions ?? 0} normal`, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50' },
    { label: 'Active Investigations', value: s.active_investigations ?? 0, sub: 'Open / Review / Escalated', icon: Briefcase, color: 'text-indigo-600 bg-indigo-50' },
    { label: 'High-Priority Alerts', value: s.high_priority_alerts ?? 0, sub: 'High & Critical severity', icon: ShieldAlert, color: 'text-rose-600 bg-rose-50' },
    { label: 'Accounts Flagged', value: s.accounts_under_investigation ?? 0, sub: 'Under monitoring', icon: Users, color: 'text-purple-600 bg-purple-50' },
    { label: 'Completed Cases', value: s.completed_investigations ?? 0, sub: 'Approved / Rejected / Closed', icon: CheckCircle2, color: 'text-emerald-600 bg-emerald-50' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Investigation Command Centre</h1>
          <p className="text-sm text-slate-500 mt-1">
            Live database metrics across transaction intelligence, multi-agent investigations, and risk triage.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            className="input w-auto py-1.5 text-xs"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Start date"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            className="input w-auto py-1.5 text-xs"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="End date"
          />
          <button onClick={load} className="btn-secondary py-1.5 text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <DisclaimerBanner text="Static Demo Notice: All statistics reflect synthetic banking records running directly in your browser (localStorage). Flagged transactions indicate statistical or pattern-based anomalies requiring human review — never confirmed fraud." />

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map(({ label, value, sub, icon: Icon, color }) => (
          <div key={label} className="card p-4">
            <div className="flex items-start justify-between">
              <div className="text-xs font-semibold text-slate-500 leading-tight">{label}</div>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2.5">{value.toLocaleString()}</div>
            <div className="text-[11px] text-slate-500 mt-1 truncate">{sub}</div>
          </div>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-5 lg:col-span-2">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Transaction Volume Over Time</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.charts?.volume_over_time || []}>
                <defs>
                  <linearGradient id="volFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#17645F" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#17645F" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD2" />
                <XAxis dataKey="date" tickFormatter={formatShortDate} tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                <Tooltip formatter={(v: any) => [formatINR(Number(v)), 'Volume']} />
                <Area type="monotone" dataKey="volume" stroke="#17645F" strokeWidth={2.5} fill="url(#volFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Suspicious vs Normal</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.charts?.suspicious_vs_normal || []}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={56}
                  outerRadius={84}
                  paddingAngle={3}
                >
                  {(data?.charts?.suspicious_vs_normal || []).map((_: any, i: number) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Risk Distribution</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts?.risk_distribution || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD2" />
                <XAxis dataKey="level" tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                <Tooltip />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {(data?.charts?.risk_distribution || []).map((entry: any) => (
                    <Cell key={entry.level} fill={RISK_COLORS[entry.level] || '#17645F'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Transaction Categories</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts?.categories || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD2" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                <YAxis dataKey="category" type="category" width={105} tick={{ fontSize: 10.5, fill: '#364B48' }} axisLine={{ stroke: '#D9CFC3' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#17645F" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Investigation Status</h3>
          <div className="h-56">
            {(data?.charts?.investigation_statuses || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No cases created yet. Visit Alerts to start an investigation.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts?.investigation_statuses || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD2" />
                  <XAxis dataKey="status" tick={{ fontSize: 10.5, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5B6B68' }} axisLine={{ stroke: '#D9CFC3' }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#FF6845" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Alerts</h3>
            <Link to="/alerts" className="text-xs font-medium text-blue-600 hover:underline">View all</Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.recent_alerts || []).map((a: any) => (
              <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                    <span className="font-mono">{a.alert_code}</span>
                    <SeverityBadge value={a.severity} />
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">{a.detection_type} • {a.transaction_id}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-slate-800">{Math.round(a.anomaly_score * 100)}/100</div>
                  <div className="text-[10.5px] text-slate-400">{formatShortDate(a.detected_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">High-Priority Accounts</h3>
            <Link to="/network" className="text-xs font-medium text-blue-600 hover:underline">Explore graph</Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.high_priority_accounts || []).map((acc: any) => (
              <div key={acc.account_number} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                    <span className="font-mono text-blue-700">{acc.account_number}</span>
                    <SeverityBadge value={acc.risk_tier} />
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">{acc.holder_name} • {acc.tx_count} txs</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-slate-800">Risk {acc.risk_score}</div>
                  <div className="text-[10.5px] text-slate-400">Out {formatINR(acc.total_outgoing)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Active Investigations</h3>
            <Link to="/investigations" className="text-xs font-medium text-blue-600 hover:underline">Manage cases</Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.active_investigations || []).length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-400 text-center">No investigations yet. Launch one from Alerts & Detection.</div>
            ) : (
              (data?.active_investigations || []).map((inv: any) => (
                <Link key={inv.id} to={`/investigations/${inv.id}`} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">{inv.case_code} — {inv.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">Updated {formatDateTime(inv.updated_at)}</div>
                  </div>
                  <StatusBadge value={inv.status} />
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-indigo-600" />
              Latest Agent Activities & Reports
            </h3>
            <Link to="/agents" className="text-xs font-medium text-blue-600 hover:underline">Monitor</Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.latest_agent_activities || []).length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-400 text-center">No agent executions recorded yet.</div>
            ) : (
              (data?.latest_agent_activities || []).slice(0, 5).map((e: any) => (
                <div key={e.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold text-slate-800">{e.agent_name}</span>
                    <span className="text-slate-400 ml-2 font-mono">{e.case_code}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">{e.duration_ms}ms</span>
                    <StatusBadge value={e.status} />
                  </div>
                </div>
              ))
            )}
            {(data?.recent_reports || []).slice(0, 2).map((r: any) => (
              <Link key={r.id} to={`/investigations/${r.investigation_id}`} className="px-5 py-2.5 flex items-center justify-between text-xs bg-slate-50/60 hover:bg-slate-100/70">
                <span className="flex items-center gap-1.5 text-slate-700 font-medium truncate">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  {r.report_code}
                </span>
                <span className="text-[11px] text-slate-400">v{r.version}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
