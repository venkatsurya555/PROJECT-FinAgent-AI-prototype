import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldCheck, Lock, UserCheck, AlertCircle, ArrowRight } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { extractErrorMessage } from '../lib/utils'

const DEMO_ACCOUNTS = [
  { role: 'Administrator', email: 'admin@finagent.ai', pass: 'Admin@123' },
  { role: 'Financial Investigator', email: 'investigator@finagent.ai', pass: 'Investigate@123' },
  { role: 'Compliance Reviewer', email: 'compliance@finagent.ai', pass: 'Compliance@123' },
]

export const LoginPage: React.FC = () => {
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('investigator@finagent.ai')
  const [password, setPassword] = useState('Investigate@123')
  const [fullName, setFullName] = useState('')
  const [roleName, setRoleName] = useState('Financial Investigator')
  const [department, setDepartment] = useState('Financial Crime Investigation Unit')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (mode === 'login') {
        await login(email, password)
      } else {
        await register({ email, full_name: fullName, password, role_name: roleName, department })
      }
      navigate('/')
    } catch (err) {
      setError(extractErrorMessage(err, 'Authentication failed.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="ivory-theme min-h-screen flex bg-[#F3EEE8]">
      {/* Left Deep Teal Glass Brand Panel */}
      <div className="hidden lg:flex lg:w-[46%] bg-[#17645F]/[0.92] backdrop-blur-2xl text-[#F3EEE8] p-12 flex-col justify-between relative overflow-hidden">
        <div className="orb-b absolute -top-20 -right-20 w-80 h-80 rounded-full bg-[#FF6845]/30 blur-3xl pointer-events-none" />
        <div className="orb-a absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-[#0B3532]/70 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#FF6845] flex items-center justify-center shadow-md">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="text-xl font-bold tracking-tight text-white">
              FinAgent <span className="text-[#FFD2C6]">AI</span>
            </div>
            <div className="text-xs text-[#CDE1DD]">Detect. Investigate. Explain. Decide.</div>
          </div>
        </div>

        <div className="relative z-10 space-y-6 max-w-lg">
          <h1 className="text-3xl font-bold leading-tight tracking-tight text-white">
            Autonomous Multi-Agent Financial Crime Investigation Command Centre
          </h1>
          <p className="text-[#DCECE9] text-sm leading-relaxed">
            Six specialized AI agents orchestrated with LangGraph collaborate with statistical anomaly
            detection, NetworkX relationship graphs, and traceable evidence to assist human
            investigators—without ever claiming an anomaly is confirmed fraud.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              ['6 AI Agents', 'LangGraph orchestrated'],
              ['Hybrid ML', 'Isolation Forest + Rules'],
              ['Graph Tracing', 'NetworkX + React Flow'],
              ['Human Authority', 'RBAC + Audit Trail'],
            ].map(([title, sub]) => (
              <div key={title} className="rounded-xl bg-[#104945] border border-white/12 p-3.5">
                <div className="text-sm font-semibold text-white">{title}</div>
                <div className="text-xs text-[#CDE1DD] mt-0.5">{sub}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-xs text-[#CDE1DD] flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#FF6845]" />
          <span>Synthetic demonstration environment — no real banking credentials required.</span>
        </div>
      </div>

      {/* Right Warm Ivory Auth Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-2.5 mb-6">
            <div className="w-9 h-9 rounded-lg bg-[#17645F] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-[#FF6845]" />
            </div>
            <div>
              <div className="font-bold text-[#162826]">FinAgent AI</div>
              <div className="text-[11px] text-[#647572]">Detect. Investigate. Explain. Decide.</div>
            </div>
          </div>

          <div className="card page-enter p-7">
            <div className="mb-6">
              <h2 className="text-xl font-bold text-[#162826]">
                {mode === 'login' ? 'Sign in to workspace' : 'Create demo account'}
              </h2>
              <p className="text-xs text-[#647572] mt-1">
                Role-based access for investigation and compliance review
              </p>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#ECE5DC] mb-5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => { setMode('login'); setError('') }}
                className={`py-2 rounded-md transition-colors ${mode === 'login' ? 'bg-[#17645F] text-white shadow-sm' : 'text-[#5B6B68]'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('register'); setError('') }}
                className={`py-2 rounded-md transition-colors ${mode === 'register' ? 'bg-[#17645F] text-white shadow-sm' : 'text-[#5B6B68]'}`}
              >
                Register (Demo)
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-[#FFEBE5] border border-[#FFC4B5] text-[#B53418] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="label">Full Name</label>
                    <input
                      className="input"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Ananya Rao"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label">Role</label>
                      <select className="input" value={roleName} onChange={(e) => setRoleName(e.target.value)}>
                        <option>Financial Investigator</option>
                        <option>Compliance Reviewer</option>
                        <option>Administrator</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Department</label>
                      <input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="label">Email Address</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@finagent.ai"
                />
              </div>

              <div>
                <label className="label">Password</label>
                <input
                  className="input"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                />
              </div>

              <button type="submit" disabled={submitting} className="btn-navy w-full py-2.5 font-semibold">
                <span>{submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {mode === 'login' && (
              <div className="mt-6 pt-5 border-t border-[#EFE9E1]">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#82918E] mb-2.5 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#17645F]" />
                  Quick-fill Demo Role Accounts
                </div>
                <div className="space-y-1.5">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setEmail(acc.email)
                        setPassword(acc.pass)
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg border border-[#E2D9CE] bg-[#F8F5F1] hover:border-[#17645F] hover:bg-[#E4F0EE] transition-colors flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-[#17645F]">{acc.role}</span>
                      <span className="font-mono text-[11px] text-[#647572]">{acc.email}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
