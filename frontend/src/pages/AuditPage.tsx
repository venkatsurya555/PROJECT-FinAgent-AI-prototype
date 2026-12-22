import React, { useEffect, useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/utils'

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([])
  const [eventType, setEventType] = useState('all')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (eventType !== 'all') params.event_type = eventType
      const res = await api.get('/api/audit', { params })
      setLogs(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [eventType])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Append-Only Audit History</h1>
          <p className="text-sm text-slate-500 mt-1">
            Immutable operational record of logins, CSV imports, detections, agent executions, reports, and human decisions.
          </p>
        </div>
        <div className="flex gap-2">
          <select className="input w-auto text-xs" value={eventType} onChange={(e) => setEventType(e.target.value)}>
            <option value="all">All Event Types</option>
            <option value="user_login">user_login</option>
            <option value="csv_uploaded">csv_uploaded</option>
            <option value="detection_run">detection_run</option>
            <option value="investigation_created">investigation_created</option>
            <option value="investigation_started">investigation_started</option>
            <option value="agent_workflow_completed">agent_workflow_completed</option>
            <option value="report_generated">report_generated</option>
            <option value="human_decision_recorded">human_decision_recorded</option>
          </select>
          <button onClick={load} className="btn-secondary text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Event ID</th>
                <th className="th">Event Type</th>
                <th className="th">Actor</th>
                <th className="th">Resource</th>
                <th className="th">Details</th>
                <th className="th">Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr><td colSpan={6} className="td text-center py-8 text-slate-400"><History className="w-6 h-6 mx-auto mb-1 text-slate-300" />No audit entries found.</td></tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <td className="td font-mono text-[11px] font-bold text-slate-900 whitespace-nowrap">{l.event_code}</td>
                    <td className="td font-mono text-xs text-indigo-700 whitespace-nowrap">{l.event_type}</td>
                    <td className="td text-xs text-slate-700">{l.actor_email}</td>
                    <td className="td font-mono text-[11px] text-slate-500 whitespace-nowrap">{l.resource_type}:{l.resource_id}</td>
                    <td className="td font-mono text-[10.5px] text-slate-500 max-w-[210px] truncate" title={JSON.stringify(l.details)}>{JSON.stringify(l.details)}</td>
                    <td className="td text-xs text-slate-400 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
