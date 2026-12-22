import React, { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Bot,
  Briefcase,
  Database,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Network,
  Scale,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: Database },
  { to: '/alerts', label: 'Alerts & Detection', icon: AlertTriangle },
  { to: '/investigations', label: 'Cases & Agents', icon: Briefcase },
  { to: '/agents', label: 'Agent Monitor', icon: Bot },
  { to: '/network', label: 'Network Explorer', icon: Network },
  { to: '/evidence', label: 'Evidence Centre', icon: ShieldCheck },
  { to: '/compliance', label: 'Compliance Rules', icon: Scale },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/assistant', label: 'Ask FinAgent AI', icon: MessageSquareText },
  { to: '/audit', label: 'Audit History', icon: History },
]

export const Layout: React.FC = () => {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <div className="ivory-theme h-screen flex relative overflow-hidden bg-[#F3EEE8]">
      {/* Slowly drifting ambient orbs behind frosted glass surfaces (including directly behind sidebar) */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="orb-a absolute -top-20 -left-16 w-[380px] h-[380px] rounded-full bg-[#2A9D8F]/42 blur-[85px]" />
        <div className="orb-c absolute top-[34%] -left-10 w-[280px] h-[280px] rounded-full bg-[#FF6845]/38 blur-[80px]" />
        <div className="orb-b absolute -bottom-16 left-[40px] w-[340px] h-[340px] rounded-full bg-[#17645F]/38 blur-[85px]" />
        <div className="orb-b absolute top-[14%] right-[-60px] w-[420px] h-[420px] rounded-full bg-[#FF6845]/20 blur-[95px]" />
        <div className="orb-c absolute bottom-[-100px] left-[36%] w-[440px] h-[440px] rounded-full bg-[#2A9D8F]/16 blur-[100px]" />
        <div className="orb-a absolute bottom-[8%] right-[12%] w-[320px] h-[320px] rounded-full bg-[#FF9A7D]/22 blur-[90px]" />
      </div>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0B3532]/45 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Persistent Floating Frosted Glass Sidebar (always fixed/constant) */}
      <aside
        className={`fixed lg:relative lg:my-3 lg:ml-3 lg:h-[calc(100vh-1.5rem)] lg:shrink-0 lg:rounded-2xl inset-y-0 left-0 z-40 w-64 glass-sidebar text-[#F3EEE8] flex flex-col overflow-hidden transition-transform duration-300 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Subtle internal glass refraction sheen */}
        <div className="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute bottom-20 -left-14 w-48 h-48 rounded-full bg-[#FF6845]/18 blur-3xl" />

        <div className="relative z-10 px-5 py-5 border-b border-white/20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FF6845] to-[#FF8A6B] flex items-center justify-center border border-white/35 shadow-[0_6px_18px_rgba(255,104,69,0.45),inset_0_1px_0_rgba(255,255,255,0.45)]">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-[15px] tracking-tight text-white leading-none drop-shadow-sm">
                FinAgent <span className="text-[#FFD9CE]">AI</span>
              </div>
              <div className="text-[10.5px] text-white/75 mt-1 tracking-wide">
                Detect. Investigate. Explain.
              </div>
            </div>
          </div>
          <button
            className="lg:hidden text-white/80 hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="relative z-10 flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-medium transition-all duration-200 border ${
                  isActive
                    ? 'glass-nav-active text-white font-semibold translate-x-0.5'
                    : 'text-white/85 border-transparent hover:bg-white/14 hover:border-white/20 hover:backdrop-blur-md hover:text-white hover:translate-x-0.5'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full bg-[#FF6845] shadow-[0_0_10px_rgba(255,104,69,0.9)]" />
                  )}
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#FFD2C6]' : ''}`} />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="relative z-10 p-3.5 m-3 rounded-xl glass-inset-card">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#FFE0D7]">
            <Sparkles className="w-3.5 h-3.5 text-[#FF8566]" />
            <span>Demo Workflow</span>
          </div>
          <p className="text-[11px] text-white/80 mt-1 leading-relaxed">
            Synthetic banking data. Human investigators retain final authority.
          </p>
          <button
            onClick={() => {
              setSidebarOpen(false)
              navigate('/alerts?demo=1')
            }}
            className="mt-2.5 w-full py-1.5 px-2.5 rounded-lg bg-gradient-to-r from-[#FF6845] to-[#FF8262] hover:from-[#E85534] hover:to-[#FF6845] text-white text-xs font-semibold transition-all border border-white/30 shadow-[0_6px_16px_rgba(255,104,69,0.42),inset_0_1px_0_rgba(255,255,255,0.35)]"
          >
            Launch Demo Mode
          </button>
        </div>
      </aside>

      {/* Main Content (scrolls independently while sidebar remains constant) */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        {/* Top Frosted Glass Warm Ivory Navigation Bar */}
        <header className="sticky top-0 z-20 shrink-0 h-16 bg-[#FFFEFC]/[0.72] backdrop-blur-2xl border-b border-white/75 shadow-[0_4px_20px_rgba(23,100,95,0.06),0_1px_0_rgba(210,198,184,0.5)] px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 rounded-lg text-[#17645F] hover:bg-[#ECE5DC]"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-[#17645F] bg-[#E4F0EE]/80 backdrop-blur-md border border-white/80 rounded-full px-3 py-1 shadow-sm">
              <span className="w-2 h-2 rounded-full bg-[#FF6845] live-dot" />
              <Activity className="w-3.5 h-3.5 text-[#17645F]" />
              <span>Multi-Agent Engine Online</span>
            </div>
            <span className="hidden md:inline text-xs text-[#6E7E7B]">
              Detect. Investigate. Explain. Decide.
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-sm font-semibold text-[#162826] leading-tight">
                {user?.full_name}
              </div>
              <div className="text-[11px] text-[#17645F] font-medium">
                {user?.role_name}
              </div>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#17645F] text-[#F3EEE8] font-bold text-sm flex items-center justify-center border-2 border-[#FF6845]/70">
              {(user?.full_name || 'U').slice(0, 1).toUpperCase()}
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg text-[#647572] hover:text-[#FF6845] hover:bg-[#FFEBE5] transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main key={location.pathname} className="page-enter flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
