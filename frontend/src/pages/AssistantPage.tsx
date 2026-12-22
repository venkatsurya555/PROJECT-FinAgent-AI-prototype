import React, { useEffect, useState } from 'react'
import { MessageSquareText, Send, Sparkles, Database } from 'lucide-react'
import { api } from '../lib/api'
import { DisclaimerBanner } from '../components/Badges'

const SAMPLE_PROMPTS = [
  'Trace the money movement from ACC-301',
  'Show all connected accounts for ACC-104',
  'Which detection rules were triggered?',
  'What evidence supports this alert?',
  'What information is still missing?',
]

export const AssistantPage: React.FC = () => {
  const [cases, setCases] = useState<any[]>([])
  const [selectedCase, setSelectedCase] = useState<string>('')
  const [question, setQuestion] = useState('')
  const [history, setHistory] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    api.get('/api/investigations').then((r) => {
      setCases(r.data)
      if (r.data.length > 0) setSelectedCase(String(r.data[0].id))
    }).catch(() => {})
  }, [])

  const ask = async (qOverride?: string) => {
    const q = (qOverride ?? question).trim()
    if (!q) return
    setLoading(true)
    if (!qOverride) setQuestion('')
    try {
      const payload: any = { question: q }
      if (selectedCase) payload.investigation_id = Number(selectedCase)
      const res = await api.post('/api/assistant/ask', payload)
      setHistory((prev) => [res.data, ...prev])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Ask FinAgent AI</h1>
          <p className="text-sm text-slate-500 mt-1">
            Grounded investigation assistant that retrieves actual database facts and never invents transactions or relationships.
          </p>
        </div>
        <select className="input w-auto text-xs" value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)}>
          <option value="">Global Dataset Context</option>
          {cases.map((c) => (
            <option key={c.id} value={c.id}>{c.case_code} — {c.title}</option>
          ))}
        </select>
      </div>

      <DisclaimerBanner text="Factual Grounding: Every answer separates Verified Retrieved Facts (straight from SQL records & NetworkX) from Explanatory Commentary." />

      <div className="card p-5 space-y-4">
        <form onSubmit={(e) => { e.preventDefault(); ask() }} className="flex gap-2">
          <input
            className="input flex-1"
            placeholder="Ask e.g., 'Trace the money movement from ACC-301' or 'Why was TXN-10120 flagged?'"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" disabled={loading} className="btn-primary px-5">
            <Send className="w-4 h-4" /> {loading ? 'Retrieving...' : 'Ask'}
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_PROMPTS.map((p) => (
            <button key={p} onClick={() => ask(p)} className="text-xs px-3 py-1.5 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 transition-colors flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" /> {p}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {history.length === 0 ? (
          <div className="card p-10 text-center text-sm text-slate-400">
            <MessageSquareText className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            Ask a question above to query real investigation evidence and account relationships.
          </div>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="text-sm font-bold text-slate-900">“{item.question}”</div>
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">{item.mode}</span>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">Explanation</div>
                <p className="text-sm text-slate-700 leading-relaxed">{item.explanation}</p>
              </div>
              {item.retrieved_facts?.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5" /> Retrieved Database Facts ({item.retrieved_facts.length})
                  </div>
                  {item.retrieved_facts.map((f: any, fi: number) => (
                    <div key={fi} className="text-xs text-slate-700 border-b border-slate-200/70 last:border-0 pb-1.5 last:pb-0">
                      <span className="font-mono font-bold text-blue-700 mr-2">[{f.reference}]</span>
                      {f.detail}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
