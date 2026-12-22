import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FileText } from 'lucide-react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/utils'
import { StatusBadge } from '../components/Badges'

export const ReportsPage: React.FC = () => {
  const [reports, setReports] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/api/reports').then((r) => setReports(r.data)).finally(() => setLoading(false))
  }, [])

  const downloadPdf = async (invId: number, code: string) => {
    const resp = await api.get(`/api/investigations/${invId}/report/pdf`, { responseType: 'blob' })
    const url = window.URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${code}.pdf`
    a.click()
    window.URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Investigation Reports</h1>
        <p className="text-sm text-slate-500 mt-1">
          Structured, audit-ready PDF reports generated from completed multi-agent investigation workflows.
        </p>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading reports...</div>
        ) : reports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No reports generated yet. Run a multi-agent investigation to generate downloadable PDF reports.
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Report Code</th>
                <th className="th">Case</th>
                <th className="th">Title</th>
                <th className="th">Version</th>
                <th className="th">Risk</th>
                <th className="th">Status</th>
                <th className="th">Generated</th>
                <th className="th text-right">PDF</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="td font-mono text-xs font-bold text-slate-900">{r.report_code}</td>
                  <td className="td font-mono text-xs"><Link className="text-blue-700 hover:underline" to={`/investigations/${r.investigation_id}`}>{r.case_code}</Link></td>
                  <td className="td text-xs text-slate-700 max-w-xs truncate">{r.title}</td>
                  <td className="td text-xs">v{r.version}</td>
                  <td className="td text-xs font-bold">{r.risk_score ?? '—'}</td>
                  <td className="td"><StatusBadge value={r.status} /></td>
                  <td className="td text-xs text-slate-400 whitespace-nowrap">{formatDateTime(r.generated_at)}</td>
                  <td className="td text-right">
                    <button onClick={() => downloadPdf(r.investigation_id, r.report_code)} className="btn-secondary py-1 px-2.5 text-xs">
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
