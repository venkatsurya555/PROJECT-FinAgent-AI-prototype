import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/utils'
import { DisclaimerBanner, StatusBadge } from '../components/Badges'

export const EvidencePage: React.FC = () => {
  const [items, setItems] = useState<any[]>([])
  const [evType, setEvType] = useState('all')
  const [selected, setSelected] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (evType !== 'all') params.evidence_type = evType
      const res = await api.get('/api/evidence', { params })
      setItems(res.data)
      if (!selected && res.data.length > 0) setSelected(res.data[0])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [evType])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Evidence Centre</h1>
        <p className="text-sm text-slate-500 mt-1">
          Every investigative finding connects directly to traceable database records and transaction identifiers.
        </p>
      </div>

      <DisclaimerBanner text="Evidence Integrity Guarantee: AI-generated commentary is never classified as verified source evidence. Verified records link strictly to stored transactions and account histories." />

      <div className="card p-3 flex flex-wrap gap-2">
        {[
          'all',
          'source_transaction',
          'account_history',
          'transaction_chain',
          'network_analysis',
          'detection_rule_match',
          'compliance_rule_result',
        ].map((t) => (
          <button
            key={t}
            onClick={() => setEvType(t)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
              evType === t ? 'bg-[#0F172A] text-white border-[#0F172A]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t === 'all' ? 'All Evidence' : t.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card lg:col-span-2 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-400">Loading evidence...</div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              No evidence collected yet. Run a multi-agent investigation to populate traceable evidence.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {items.map((e) => (
                <button
                  key={e.id}
                  onClick={() => setSelected(e)}
                  className={`w-full text-left p-4 hover:bg-slate-50 transition-colors ${selected?.id === e.id ? 'bg-blue-50/70 border-l-4 border-l-blue-600' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{e.evidence_code}</span>
                      <span className="text-[10.5px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">{e.evidence_type.replace(/_/g, ' ')}</span>
                    </div>
                    <StatusBadge value={e.verification_status} />
                  </div>
                  <div className="text-xs font-semibold text-slate-800 mt-1">{e.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                    <span className="font-mono text-blue-700">{e.case_code}</span>
                    <span>{formatDateTime(e.collected_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 space-y-4 h-fit">
          <h3 className="text-sm font-bold text-slate-900">Evidence Detail Viewer</h3>
          {!selected ? (
            <p className="text-xs text-slate-400">Select an evidence item from the list to inspect full provenance.</p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-sm text-blue-700">{selected.evidence_code}</span>
                <StatusBadge value={selected.verification_status} />
              </div>
              <div><span className="text-slate-400 block">Title</span><b className="text-slate-900">{selected.title}</b></div>
              <div><span className="text-slate-400 block">Description</span><p className="text-slate-700 leading-relaxed mt-0.5">{selected.description}</p></div>
              <div><span className="text-slate-400 block">Source Reference</span><span className="font-mono text-slate-800">{selected.source_reference}</span></div>
              <div>
                <span className="text-slate-400 block mb-1">Linked Transaction IDs</span>
                <div className="flex flex-wrap gap-1">
                  {(selected.source_transaction_ids || []).map((tid: string) => (
                    <span key={tid} className="font-mono text-[10.5px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">{tid}</span>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className="text-slate-400">AI-generated? <b>{selected.is_ai_generated ? 'Yes' : 'No (Source/Derived)'}</b></span>
                <Link to={`/investigations/${selected.investigation_id}`} className="text-blue-600 font-semibold hover:underline">Open Case →</Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
