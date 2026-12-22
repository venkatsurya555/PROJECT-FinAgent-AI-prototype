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
    <div className="ivory-theme min-h-screen flex relative overflow-x-hidden bg-[#F3EEE8]">
      {/* Slowly drifting ambient orbs behind frosted glass surfaces */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="orb-a absolute -top-24 left-[12%] w-[460px] h-[460px] rounded-full bg-[#17645F]/20 blur-[95px]" />
        <div className="orb-b absolute top-[18%] right-[-60px] w-[420px] h-[420px] rounded-full bg-[#FF6845]/20 blur-[95px]" />
        <div className="orb-c absolute bottom-[-100px] left-[32%] w-[440px] h-[440px] rounded-full bg-[#2A9D8F]/16 blur-[100px]" />
        <div className="orb-a absolute bottom-[8%] right-[12%] w-[320px] h-[320px] rounded-full bg-[#FF9A7D]/22 blur-[90px]" />
      </div>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0B3532]/45 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Persistent Frosted Deep Teal Green Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#17645F]/[0.88] backdrop-blur-2xl text-[#F3EEE8] flex flex-col border-r border-white/20 transition-transform duration-300 shadow-[6px_0_32px_rgba(23,100,95,0.18)] ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/15 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#FF6845] flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-[15px] tracking-tight text-white leading-none">
                FinAgent <span className="text-[#FFD2C6]">AI</span>
              </div>
              <div className="text-[10.5px] text-[#CDE1DD] mt-1 tracking-wide">
                Detect. Investigate. Explain.
              </div>
            </div>
          </div>
          <button
            className="lg:hidden text-[#CDE1DD] hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-[#F3EEE8]/95 text-[#104945] font-semibold shadow-[0_6px_16px_rgba(11,53,50,0.22)] translate-x-0.5'
                    : 'text-[#E3EFED] hover:bg-white/12 hover:text-white hover:translate-x-0.5'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3.5 m-3 rounded-xl bg-[#104945] border border-white/12">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#FFD2C6]">
            <Sparkles className="w-3.5 h-3.5 text-[#FF6845]" />
            <span>Demo Workflow</span>
          </div>
          <p className="text-[11px] text-[#CDE1DD] mt-1 leading-relaxed">
            Synthetic banking data. Human investigators retain final authority.
          </p>
          <button
            onClick={() => {
              setSidebarOpen(false)
              navigate('/alerts?demo=1')
            }}
            className="mt-2.5 w-full py-1.5 px-2.5 rounded-lg bg-[#FF6845] hover:bg-[#E85534] text-white text-xs font-semibold transition-colors shadow-sm"
          >
            Launch Demo Mode
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Top Frosted Glass Warm Ivory Navigation Bar */}
        <header className="sticky top-0 z-20 h-16 bg-[#FFFEFC]/[0.72] backdrop-blur-2xl border-b border-white/75 shadow-[0_4px_20px_rgba(23,100,95,0.06),0_1px_0_rgba(210,198,184,0.5)] px-4 sm:px-6 flex items-center justify-between">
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
