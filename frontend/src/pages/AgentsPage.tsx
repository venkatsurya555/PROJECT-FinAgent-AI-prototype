import React, { useEffect, useState } from 'react'
import { Bot, Cpu, RefreshCw } from 'lucide-react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/utils'
import { DisclaimerBanner, StatusBadge } from '../components/Badges'

export const AgentsPage: React.FC = () => {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/agents/status')
      setData(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Multi-Agent Orchestrator Monitor</h1>
          <p className="text-sm text-slate-500 mt-1">
            Six specialized agents orchestrated by {data?.orchestrator || 'LangGraph StateGraph'} with Pydantic-typed outputs.
          </p>
        </div>
        <button onClick={load} className="btn-secondary text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <DisclaimerBanner
        text={
          data?.llm_enabled
            ? `Active LLM Provider: ${data.llm_provider}. Analytical tasks always validate outputs against database evidence.`
            : 'LLM Provider Mode: Deterministic Rule-Based Fallback active (no external API key required). All six agents execute full Python, Pandas, Scikit-learn, and NetworkX analytics cleanly.'
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {(data?.agents || []).map((a: any) => (
          <div key={a.agent_name} className="card p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center border border-indigo-100">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Stage {a.stage}</div>
                  <h3 className="text-sm font-bold text-slate-900">{a.agent_name}</h3>
                </div>
              </div>
              <StatusBadge value={a.latest_status} />
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{a.responsibility}</p>
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px]">Total Runs</span>
                <b className="text-slate-900">{a.total_runs}</b>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Last Duration</span>
                <b className="font-mono text-slate-900">{a.latest_duration_ms}ms</b>
              </div>
              <div className="col-span-2 flex items-center justify-between">
                <span className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Cpu className="w-3 h-3" /> {a.latest_mode}
                </span>
                <span className="text-[11px] text-slate-400">{formatDateTime(a.last_run_at)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
