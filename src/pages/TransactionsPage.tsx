import React, { useEffect, useState } from 'react'
import { Download, Eye, Search, Upload, X, CheckCircle2, AlertTriangle } from 'lucide-react'
import { api } from '../lib/api'
import { extractErrorMessage, formatDateTime, formatINR } from '../lib/utils'
import { SeverityBadge } from '../components/Badges'
import { useAuth } from '../context/AuthContext'

export const TransactionsPage: React.FC = () => {
  const { hasRole } = useAuth()
  const canUpload = hasRole('Administrator', 'Financial Investigator')

  const [items, setItems] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(false)

  // Filters
  const [search, setSearch] = useState('')
  const [account, setAccount] = useState('')
  const [txType, setTxType] = useState('all')
  const [riskStatus, setRiskStatus] = useState('all')
  const [minAmount, setMinAmount] = useState('')
  const [sortBy, setSortBy] = useState('timestamp')
  const [sortDir, setSortDir] = useState('desc')

  // Upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploadResult, setUploadResult] = useState<any>(null)
  const [uploadErr, setUploadErr] = useState('')
  const [uploading, setUploading] = useState(false)
  const [detailTx, setDetailTx] = useState<any>(null)

  const load = async (targetPage = page) => {
    setLoading(true)
    try {
      const params: Record<string, any> = {
        page: targetPage,
        page_size: 20,
        sort_by: sortBy,
        sort_dir: sortDir,
      }
      if (search.trim()) params.search = search.trim()
      if (account.trim()) params.account = account.trim()
      if (txType !== 'all') params.tx_type = txType
      if (riskStatus !== 'all') params.risk_status = riskStatus
      if (minAmount) params.min_amount = Number(minAmount)
      const res = await api.get('/api/transactions', { params })
      setItems(res.data.items)
      setTotal(res.data.total)
      setPage(res.data.page)
      setTotalPages(res.data.total_pages)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(1)
  }, [sortBy, sortDir, txType, riskStatus])

  const handleUpload = async (previewOnly: boolean) => {
    if (!selectedFile) return
    setUploading(true)
    setUploadErr('')
    try {
      const fd = new FormData()
      fd.append('file', selectedFile)
      const res = await api.post(`/api/transactions/upload?preview_only=${previewOnly}`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setUploadResult(res.data)
      if (!previewOnly) {
        await load(1)
      }
    } catch (err) {
      setUploadErr(extractErrorMessage(err, 'Failed to process CSV upload.'))
    } finally {
      setUploading(false)
    }
  }

  const downloadSample = (variant: 'suspicious' | 'clean') => {
    const a = document.createElement('a')
    a.href = `/sample_data/${variant}_transactions.csv`
    a.download = `finagent_sample_${variant}.csv`
    a.click()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Transaction Intelligence</h1>
          <p className="text-sm text-slate-500 mt-1">
            Upload, validate, normalize, and explore banking transaction records stored in the database.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => downloadSample('suspicious')} className="btn-secondary text-xs">
            <Download className="w-3.5 h-3.5" /> Sample Suspicious CSV
          </button>
          <button onClick={() => downloadSample('clean')} className="btn-secondary text-xs">
            <Download className="w-3.5 h-3.5" /> Sample Clean CSV
          </button>
        </div>
      </div>

      {/* CSV Upload Card */}
      {canUpload && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">CSV Transaction Ingestion</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Required columns: <span className="font-mono">transaction_id, timestamp, sender_account, receiver_account, amount</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".csv"
                onChange={(e) => {
                  setSelectedFile(e.target.files?.[0] || null)
                  setUploadResult(null)
                  setUploadErr('')
                }}
                className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-medium hover:file:bg-slate-200"
              />
              <button disabled={!selectedFile || uploading} onClick={() => handleUpload(true)} className="btn-secondary text-xs">
                Preview & Validate
              </button>
              <button disabled={!selectedFile || uploading} onClick={() => handleUpload(false)} className="btn-primary text-xs">
                <Upload className="w-3.5 h-3.5" /> {uploading ? 'Processing...' : 'Import to Database'}
              </button>
            </div>
          </div>

          {uploadErr && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{uploadErr}</span>
            </div>
          )}

          {uploadResult && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  {uploadResult.preview_only ? 'Validation Preview' : `Imported Batch ${uploadResult.batch_code}`}
                </span>
                <span>Total: <b>{uploadResult.total_rows}</b></span>
                <span className="text-emerald-700">Valid: <b>{uploadResult.valid_rows}</b></span>
                {!uploadResult.preview_only && (
                  <span className="text-blue-700">Imported: <b>{uploadResult.imported_rows}</b></span>
                )}
                <span className="text-amber-700">Duplicates Skipped: <b>{uploadResult.duplicate_rows}</b></span>
                <span className="text-rose-700">Invalid Rows: <b>{uploadResult.invalid_rows}</b></span>
              </div>
              {uploadResult.preview?.length > 0 && (
                <div className="overflow-x-auto max-h-44 border border-slate-200 rounded-lg bg-white">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="th py-2">Tx ID</th>
                        <th className="th py-2">Sender</th>
                        <th className="th py-2">Receiver</th>
                        <th className="th py-2">Amount</th>
                        <th className="th py-2">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploadResult.preview.slice(0, 6).map((r: any) => (
                        <tr key={r.transaction_id}>
                          <td className="td py-1.5 font-mono">{r.transaction_id}</td>
                          <td className="td py-1.5 font-mono">{r.sender_account}</td>
                          <td className="td py-1.5 font-mono">{r.receiver_account}</td>
                          <td className="td py-1.5">{formatINR(r.amount, r.currency)}</td>
                          <td className="td py-1.5">{r.timestamp}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {uploadResult.errors?.length > 0 && (
                <div className="text-[11px] text-amber-800 space-y-0.5 max-h-24 overflow-y-auto">
                  {uploadResult.errors.slice(0, 6).map((e: any, i: number) => (
                    <div key={i}>Row {e.row} ({e.transaction_id}): {e.error}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div className="lg:col-span-2">
          <label className="label">Search ID / Account / Note</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              className="input pl-9"
              placeholder="TXN-10001 or ACC-101..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load(1)}
            />
          </div>
        </div>
        <div>
          <label className="label">Account Exact</label>
          <input className="input font-mono" placeholder="ACC-301" value={account} onChange={(e) => setAccount(e.target.value)} />
        </div>
        <div>
          <label className="label">Risk Status</label>
          <select className="input" value={riskStatus} onChange={(e) => setRiskStatus(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="suspicious">All Suspicious</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
          </select>
        </div>
        <div>
          <label className="label">Min Amount (INR)</label>
          <input className="input" type="number" placeholder="0" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button onClick={() => load(1)} className="btn-primary flex-1">Filter</button>
          <button
            onClick={() => {
              setSearch('')
              setAccount('')
              setTxType('all')
              setRiskStatus('all')
              setMinAmount('')
              setTimeout(() => load(1), 50)
            }}
            className="btn-secondary px-3"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700">{total.toLocaleString()} transaction(s) found</span>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Sort:</span>
            <select className="input py-1 text-xs w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="timestamp">Timestamp</option>
              <option value="amount">Amount</option>
              <option value="anomaly_score">Anomaly Score</option>
              <option value="transaction_id">Transaction ID</option>
            </select>
            <select className="input py-1 text-xs w-auto" value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
              <option value="desc">Desc</option>
              <option value="asc">Asc</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Transaction ID</th>
                <th className="th">Timestamp</th>
                <th className="th">Sender</th>
                <th className="th">Receiver</th>
                <th className="th text-right">Amount</th>
                <th className="th">Channel</th>
                <th className="th">Score</th>
                <th className="th">Risk</th>
                <th className="th text-right">Details</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="td text-center py-8 text-slate-400">Loading transactions...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={9} className="td text-center py-8 text-slate-400">No matching transactions.</td></tr>
              ) : (
                items.map((tx) => (
                  <tr key={tx.transaction_id} className="hover:bg-slate-50/80">
                    <td className="td font-mono text-xs font-semibold text-slate-900">{tx.transaction_id}</td>
                    <td className="td text-xs text-slate-500 whitespace-nowrap">{formatDateTime(tx.timestamp)}</td>
                    <td className="td font-mono text-xs text-blue-700 whitespace-nowrap">{tx.sender_account}</td>
                    <td className="td font-mono text-xs text-indigo-700 whitespace-nowrap">{tx.receiver_account}</td>
                    <td className="td text-right font-semibold text-slate-900 whitespace-nowrap">{formatINR(tx.amount, tx.currency)}</td>
                    <td className="td text-xs uppercase text-slate-500">{tx.channel}</td>
                    <td className="td text-xs font-mono font-semibold">{Number(tx.anomaly_score).toFixed(2)}</td>
                    <td className="td"><SeverityBadge value={tx.risk_status} /></td>
                    <td className="td text-right">
                      <button onClick={() => setDetailTx(tx)} className="text-blue-600 hover:text-blue-800 p-1">
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => load(page - 1)} className="btn-secondary py-1 px-3 text-xs">Prev</button>
            <button disabled={page >= totalPages} onClick={() => load(page + 1)} className="btn-secondary py-1 px-3 text-xs">Next</button>
          </div>
        </div>
      </div>

      {/* Transaction Detail Modal */}
      {detailTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setDetailTx(null)}>
          <div className="card max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 font-mono">{detailTx.transaction_id}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{formatDateTime(detailTx.timestamp)}</p>
              </div>
              <button onClick={() => setDetailTx(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
              <div><span className="text-slate-400 block">Sender</span><b className="font-mono">{detailTx.sender_account}</b></div>
              <div><span className="text-slate-400 block">Receiver</span><b className="font-mono">{detailTx.receiver_account}</b></div>
              <div><span className="text-slate-400 block">Amount</span><b>{formatINR(detailTx.amount, detailTx.currency)}</b></div>
              <div><span className="text-slate-400 block">Anomaly Score</span><b>{Number(detailTx.anomaly_score).toFixed(4)}</b></div>
              <div><span className="text-slate-400 block">Type / Channel</span><b>{detailTx.transaction_type} / {detailTx.channel}</b></div>
              <div><span className="text-slate-400 block">Category</span><b>{detailTx.category}</b></div>
              <div><span className="text-slate-400 block">Location</span><b>{detailTx.location}</b></div>
              <div><span className="text-slate-400 block">Risk Status</span><SeverityBadge value={detailTx.risk_status} /></div>
            </div>
            <div className="text-xs text-slate-600"><b className="text-slate-800">Description:</b> {detailTx.description}</div>
          </div>
        </div>
      )}
    </div>
  )
}
