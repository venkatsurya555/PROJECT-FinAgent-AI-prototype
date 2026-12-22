import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Background,
  Controls,
  Edge,
  MarkerType,
  MiniMap,
  Node,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { GitBranch, RefreshCw, Search } from 'lucide-react'
import { api } from '../lib/api'
import { formatINR } from '../lib/utils'
import { SeverityBadge } from '../components/Badges'

const TIER_BORDER: Record<string, string> = {
  critical: '#FF6845',
  high: '#E85534',
  medium: '#D99326',
  low: '#17645F',
}

function layoutCircular(rawNodes: any[], centerAccount?: string): Node[] {
  const cx = 420
  const cy = 260
  const ordered = [...rawNodes].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const usePureRing = ordered.length <= 6
  const rx = usePureRing ? 240 : Math.min(Math.max(190, ordered.length * 24), 340)
  const ry = usePureRing ? 155 : Math.min(Math.max(140, ordered.length * 16), 235)
  return ordered.map((n, idx) => {
    const isCenter = centerAccount && n.id === centerAccount
    const angle = (idx / Math.max(1, ordered.length)) * Math.PI * 2 - Math.PI / 2
    const x = !usePureRing && isCenter ? cx : cx + Math.cos(angle) * rx
    const y = !usePureRing && isCenter ? cy : cy + Math.sin(angle) * ry
    const border = n.in_cycle ? '#FF6845' : TIER_BORDER[n.risk_tier] || '#17645F'
    return {
      id: n.id,
      position: { x, y },
      data: {
        label: (
          <div className="text-center px-1">
            <div className="font-mono text-[11px] font-bold" style={{ color: isCenter ? '#FFFFFF' : '#162826' }}>{n.id}</div>
            <div className="text-[9.5px] truncate max-w-[110px]" style={{ color: isCenter ? '#DCECE9' : '#5B6B68' }}>{n.holder_name || ''}</div>
          </div>
        ),
        raw: n,
      },
      style: {
        background: isCenter ? '#17645F' : n.in_cycle ? '#FFEBE5' : '#FFFEFC',
        border: `${isCenter || n.in_cycle ? 2.5 : 1.5}px solid ${border}`,
        borderRadius: 12,
        padding: '7px 10px',
        width: 138,
        boxShadow: isCenter
          ? '0 6px 18px rgba(23, 100, 95, 0.28)'
          : n.in_cycle
          ? '0 4px 14px rgba(255, 104, 69, 0.22)'
          : '0 2px 8px rgba(22, 40, 38, 0.08)',
      },
    }
  })
}

export const NetworkPage: React.FC = () => {
  const [searchParams] = useSearchParams()
  const initialAcc = searchParams.get('account') || ''

  const [accounts, setAccounts] = useState<any[]>([])
  const [focusAccount, setFocusAccount] = useState(initialAcc)
  const [traceTarget, setTraceTarget] = useState('')
  const [minAmount, setMinAmount] = useState('')
  const [stats, setStats] = useState<any>(null)
  const [selectedNode, setSelectedNode] = useState<any>(null)
  const [traceResult, setTraceResult] = useState<any>(null)
  const [recentTxs, setRecentTxs] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])

  const applyGraphData = (rawNodes: any[], rawEdges: any[], center?: string) => {
    setNodes(layoutCircular(rawNodes, center))
    setEdges(
      rawEdges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: formatINR(e.total_amount, e.currency),
        animated: Boolean(e.in_cycle || e.suspicious),
        markerEnd: { type: MarkerType.ArrowClosed, color: e.in_cycle ? '#FF6845' : e.suspicious ? '#E85534' : '#17645F' },
        style: {
          stroke: e.in_cycle ? '#FF6845' : e.suspicious ? '#E85534' : '#4E827E',
          strokeWidth: e.in_cycle ? 2.5 : e.suspicious ? 2 : 1.4,
        },
        labelStyle: { fontSize: 10, fontWeight: 600, fill: '#162826' },
        labelBgStyle: { fill: '#FFFEFC', fillOpacity: 0.95, stroke: '#E2D9CE', strokeWidth: 0.8 },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
      }))
    )
  }

  const loadGraph = async (acctOverride?: string) => {
    setLoading(true)
    setTraceResult(null)
    try {
      const targetAcct = (acctOverride !== undefined ? acctOverride : focusAccount).trim().toUpperCase()
      const params: Record<string, any> = {}
      if (minAmount) params.min_amount = Number(minAmount)

      if (targetAcct) {
        const res = await api.get(`/api/network/accounts/${encodeURIComponent(targetAcct)}`, { params: { ...params, depth: 2 } })
        applyGraphData(res.data.nodes || [], res.data.edges || [], targetAcct)
        setStats(res.data.stats)
        setRecentTxs(res.data.recent_transactions || [])
        const found = (res.data.nodes || []).find((n: any) => n.id === targetAcct)
        setSelectedNode(found || null)
      } else {
        const res = await api.get('/api/network/overview', { params })
        applyGraphData(res.data.nodes || [], res.data.edges || [])
        setStats(res.data.stats)
        setRecentTxs([])
      }
    } finally {
      setLoading(false)
    }
  }

  const runTrace = async () => {
    if (!focusAccount.trim()) return
    setLoading(true)
    try {
      const params: Record<string, any> = { source: focusAccount.trim().toUpperCase(), max_hops: 5 }
      if (traceTarget.trim()) params.target = traceTarget.trim().toUpperCase()
      if (minAmount) params.min_amount = Number(minAmount)
      const res = await api.get('/api/network/trace', { params })
      setTraceResult(res.data)
      if (res.data.found) {
        applyGraphData(res.data.nodes || [], res.data.edges || [], focusAccount.trim().toUpperCase())
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    api.get('/api/network/accounts').then((r) => setAccounts(r.data)).catch(() => {})
    loadGraph(initialAcc || 'ACC-301')
    setFocusAccount(initialAcc || 'ACC-301')
  }, [])

  const onNodeClick = useCallback((_: any, node: Node) => {
    const raw = (node.data as any)?.raw
    setSelectedNode(raw)
    if (raw?.id) {
      setFocusAccount(raw.id)
      loadGraph(raw.id)
    }
  }, [])

  const cycles: string[][] = useMemo(() => stats?.cycles_involving_account || stats?.cycles || [], [stats])

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Financial Network Intelligence</h1>
          <p className="text-sm text-slate-500 mt-1">
            Interactive directed transfer graph built strictly from real database transactions via NetworkX and React Flow.
          </p>
        </div>
        <button onClick={() => { setFocusAccount(''); loadGraph('') }} className="btn-secondary text-xs">
          <RefreshCw className="w-3.5 h-3.5" /> Show Full Graph
        </button>
      </div>

      {/* Controls */}
      <div className="card p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div>
          <label className="label">Focus Account</label>
          <select className="input font-mono text-xs" value={focusAccount} onChange={(e) => setFocusAccount(e.target.value)}>
            <option value="">All Accounts</option>
            {accounts.map((a) => (
              <option key={a.account_number} value={a.account_number}>
                {a.account_number} ({a.risk_tier})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Trace Target (Optional)</label>
          <input className="input font-mono text-xs" placeholder="e.g., ACC-103" value={traceTarget} onChange={(e) => setTraceTarget(e.target.value)} />
        </div>
        <div>
          <label className="label">Min Edge Amount (INR)</label>
          <input className="input text-xs" type="number" placeholder="0" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} />
        </div>
        <button onClick={() => loadGraph()} className="btn-primary text-xs whitespace-nowrap">
          <Search className="w-3.5 h-3.5" /> Explore Account
        </button>
        <button onClick={runTrace} disabled={!focusAccount} className="btn-navy text-xs whitespace-nowrap">
          <GitBranch className="w-3.5 h-3.5 text-white" /> Trace Funds
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-5">
        {/* React Flow Canvas */}
        <div className="card no-lift xl:col-span-3 overflow-hidden flex flex-col">
          <div className="h-[520px] w-full relative">
            {loading && (
              <div className="absolute inset-0 z-10 bg-[#F3EEE8]/75 backdrop-blur-sm flex items-center justify-center text-xs font-medium text-[#17645F]">
                Computing NetworkX graph...
              </div>
            )}
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={onNodeClick}
              fitView
              fitViewOptions={{ padding: 0.28 }}
              style={{ background: '#F8F5F1' }}
            >
              <Background color="#D8CEC2" gap={22} size={1.2} />
              <Controls />
              <MiniMap
                style={{ width: 120, height: 80 }}
                nodeColor={(n: any) => (n.data?.raw?.in_cycle ? '#FF6845' : '#17645F')}
                maskColor="rgba(243, 238, 232, 0.7)"
              />
            </ReactFlow>
          </div>
          {/* Legend */}
          <div className="px-4 py-2.5 border-t border-[#E2D9CE] bg-[#F3EEE8] flex flex-wrap items-center gap-4 text-[11px] text-[#364B48]">
            <span className="font-semibold text-[#162826]">Legend:</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-[#FF6845] bg-[#FFEBE5] inline-block" /> Circular Flow / Critical</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-[#E85534] bg-[#FFFEFC] inline-block" /> High Risk</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-[#17645F] bg-[#17645F] inline-block" /> Focused Account</span>
            <span className="flex items-center gap-1.5"><span className="w-5 h-0.5 bg-[#FF6845] inline-block" /> Animated = Suspicious / Cycle Transfer</span>
          </div>
        </div>

        {/* Account & Graph Details Side Panel */}
        <div className="space-y-4">
          {selectedNode && (
            <div className="card p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-sm text-blue-700">{selectedNode.id}</span>
                <SeverityBadge value={selectedNode.risk_tier} />
              </div>
              <div className="font-semibold text-slate-900">{selectedNode.holder_name}</div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <div><span className="text-slate-400 block">Centrality</span><b>{selectedNode.degree_centrality}</b></div>
                <div><span className="text-slate-400 block">Risk Score</span><b>{selectedNode.risk_score}</b></div>
                <div><span className="text-slate-400 block">In-Degree</span><b>{selectedNode.in_degree}</b></div>
                <div><span className="text-slate-400 block">Out-Degree</span><b>{selectedNode.out_degree}</b></div>
              </div>
            </div>
          )}

          {stats && (
            <div className="card p-4 space-y-2 text-xs">
              <h3 className="font-bold text-slate-900">Graph Analytics (NetworkX)</h3>
              <div className="flex justify-between"><span className="text-slate-500">Connected Components</span><b>{stats.connected_components ?? '—'}</b></div>
              {stats.total_incoming !== undefined && (
                <>
                  <div className="flex justify-between"><span className="text-slate-500">Incoming Flow</span><b>{formatINR(stats.total_incoming)}</b></div>
                  <div className="flex justify-between"><span className="text-slate-500">Outgoing Flow</span><b>{formatINR(stats.total_outgoing)}</b></div>
                </>
              )}
              {cycles.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="font-semibold text-rose-700 mb-1">Circular Pattern(s) Detected ({cycles.length})</div>
                  {cycles.slice(0, 3).map((c, i) => (
                    <div key={i} className="font-mono text-[10.5px] bg-rose-50 text-rose-800 p-1.5 rounded mb-1">
                      {c.join(' → ')} → {c[0]}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {traceResult && (
            <div className="card p-4 space-y-2 text-xs">
              <h3 className="font-bold text-slate-900">Fund Trace Result</h3>
              {!traceResult.found ? (
                <div className="text-slate-500">{traceResult.message}</div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {(traceResult.paths || []).slice(0, 5).map((p: any, i: number) => (
                    <div key={i} className="p-2 rounded bg-blue-50 border border-blue-100 font-mono text-[10.5px] text-blue-900">
                      {p.nodes.join(' → ')} ({p.hop_count} hops)
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {recentTxs.length > 0 && (
            <div className="card p-4 space-y-2 text-xs">
              <h3 className="font-bold text-slate-900">Account Transfers ({recentTxs.length})</h3>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {recentTxs.slice(0, 8).map((tx) => (
                  <div key={tx.transaction_id} className="flex justify-between items-center border-b border-slate-100 pb-1">
                    <span className="font-mono text-[10.5px] text-slate-600">{tx.sender_account} → {tx.receiver_account}</span>
                    <b className="text-[11px]">{formatINR(tx.amount, tx.currency)}</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
