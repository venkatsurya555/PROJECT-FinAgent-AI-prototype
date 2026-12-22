import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Briefcase, Plus, ArrowRight, X } from 'lucide-react'
import { api } from '../lib/api'
import { extractErrorMessage, formatDateTime } from '../lib/utils'
import { SeverityBadge, StatusBadge } from '../components/Badges'
import { useAuth } from '../context/AuthContext'

export const InvestigationsPage: React.FC = () => {
  const navigate = useNavigate()
  const { hasRole } = useAuth()
  const canCreate = hasRole('Administrator', 'Financial Investigator')

  const [cases, setCases] = useState<any[]>([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [title, setTitle] = useState('')
  const [primaryTx, setPrimaryTx] = useState('')
  const [accountsText, setAccountsText] = useState('')
  const [priority, setPriority] = useState('high')
  const [description, setDescription] = useState('')
  const [err, setErr] = useState('')
  const [creating, setCreating] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (statusFilter !== 'all') params.status = statusFilter
      const res = await api.get('/api/investigations', { params })
      setCases(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [statusFilter])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreating(true)
    setErr('')
    try {
      const primary_accounts = accountsText.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
      const res = await api.post('/api/investigations', {
        title: title || undefined,
        primary_transaction_id: primaryTx.trim() || undefined,
        primary_accounts,
        priority,
        description,
      })
      setShowModal(false)
      navigate(`/investigations/${res.data.id}`)
    } catch (error) {
      setErr(extractErrorMessage(error, 'Failed to create case.'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Investigation Case Management</h1>
          <p className="text-sm text-slate-500 mt-1">
            Track active investigations, launch the six-agent workflow, review findings, and record authorized human decisions.
          </p>
        </div>
        {canCreate && (
          <button onClick={() => setShowModal(true)} className="btn-primary text-xs">
            <Plus className="w-4 h-4" /> New Investigation Case
          </button>
        )}
      </div>

      <div className="card p-4 flex flex-wrap items-center gap-2">
        {['all', 'New', 'Investigating', 'Awaiting Review', 'Escalated', 'Approved', 'Rejected', 'Closed'].map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              statusFilter === s
                ? 'bg-[#0F172A] text-white border-[#0F172A]'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {s === 'all' ? 'All Cases' : s}
          </button>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Case Code</th>
                <th className="th">Title</th>
                <th className="th">Primary Ref</th>
                <th className="th">Risk Score</th>
                <th className="th">Priority</th>
                <th className="th">Status</th>
                <th className="th">Assigned To</th>
                <th className="th">Updated</th>
                <th className="th text-right">Open</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="td text-center py-8 text-slate-400">Loading cases...</td></tr>
              ) : cases.length === 0 ? (
                <tr>
                  <td colSpan={9} className="td text-center py-10 text-slate-500">
                    <Briefcase className="w-7 h-7 mx-auto text-slate-300 mb-2" />
                    No investigation cases found. Create one above or start from an alert.
                  </td>
                </tr>
              ) : (
                cases.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="td font-mono text-xs font-bold text-blue-700">{c.case_code}</td>
                    <td className="td font-medium text-slate-900 max-w-xs truncate">{c.title}</td>
                    <td className="td font-mono text-xs text-slate-500">{c.primary_transaction_id || (c.primary_accounts || []).join(', ')}</td>
                    <td className="td font-bold text-slate-800">{c.risk_score != null ? `${c.risk_score}/100` : '—'}</td>
                    <td className="td"><SeverityBadge value={c.priority} /></td>
                    <td className="td"><StatusBadge value={c.status} /></td>
                    <td className="td text-xs text-slate-600">{c.assigned_to?.full_name || 'Unassigned'}</td>
                    <td className="td text-xs text-slate-400 whitespace-nowrap">{formatDateTime(c.updated_at)}</td>
                    <td className="td text-right">
                      <Link to={`/investigations/${c.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800">
                        Open <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setShowModal(false)}>
          <form onSubmit={handleCreate} className="card max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Create Investigation Case</h3>
              <button type="button" onClick={() => setShowModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            {err && <div className="p-2.5 rounded bg-rose-50 text-rose-700 text-xs border border-rose-200">{err}</div>}
            <div>
              <label className="label">Case Title</label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Circular Flow Investigation — Loop Accounts" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Primary Transaction ID</label>
                <input className="input font-mono" value={primaryTx} onChange={(e) => setPrimaryTx(e.target.value)} placeholder="TXN-10120" />
              </div>
              <div>
                <label className="label">Priority</label>
                <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Accounts (comma-separated)</label>
              <input className="input font-mono" value={accountsText} onChange={(e) => setAccountsText(e.target.value)} placeholder="ACC-301, ACC-302, ACC-303" />
            </div>
            <div>
              <label className="label">Description</label>
              <textarea className="input h-20" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Reason for initiating manual review..." />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowModal(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={creating} className="btn-primary">{creating ? 'Creating...' : 'Create Case'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
