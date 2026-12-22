import React from 'react'

export const SeverityBadge: React.FC<{ value?: string | null }> = ({ value }) => {
  const v = (value || 'normal').toLowerCase()
  const styles: Record<string, string> = {
    critical: 'bg-[#FF6845]/18 text-[#B53418] border-[#FF6845]/45',
    high: 'bg-[#FFEBE5] text-[#C94123] border-[#FFC4B5]',
    medium: 'bg-[#FDF3DC] text-[#9A630A] border-[#F0D59C]',
    low: 'bg-[#E4F0EE] text-[#17645F] border-[#B8D4CF]',
    normal: 'bg-[#E5F2EE] text-[#17645F] border-[#B8D6CE]',
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border capitalize ${styles[v] || 'bg-[#ECE5DC] text-[#364B48] border-[#D8CEC2]'}`}>
      {v}
    </span>
  )
}

export const StatusBadge: React.FC<{ value?: string | null }> = ({ value }) => {
  const v = value || 'New'
  const key = v.toLowerCase()
  const styles: Record<string, string> = {
    new: 'bg-[#ECE5DC] text-[#364B48] border-[#D8CEC2]',
    open: 'bg-[#FFEBE5] text-[#C94123] border-[#FFC4B5]',
    investigating: 'bg-[#E4F0EE] text-[#17645F] border-[#B8D4CF]',
    running: 'bg-[#E4F0EE] text-[#17645F] border-[#B8D4CF]',
    retrying: 'bg-[#FDF3DC] text-[#9A630A] border-[#F0D59C]',
    'awaiting review': 'bg-[#FFEBE5] text-[#C94123] border-[#FFC4B5]',
    escalated: 'bg-[#FF6845]/20 text-[#B53418] border-[#FF6845]/45',
    approved: 'bg-[#E4F0EE] text-[#104945] border-[#9EC7C0]',
    completed: 'bg-[#E4F0EE] text-[#104945] border-[#9EC7C0]',
    reviewed: 'bg-[#E4F0EE] text-[#104945] border-[#9EC7C0]',
    rejected: 'bg-[#FFEBE5] text-[#B53418] border-[#FFC4B5]',
    dismissed: 'bg-[#ECE5DC] text-[#647572] border-[#D8CEC2]',
    failed: 'bg-[#FFEBE5] text-[#B53418] border-[#FFC4B5]',
    closed: 'bg-[#ECE5DC] text-[#364B48] border-[#D8CEC2]',
    verified_record: 'bg-[#E4F0EE] text-[#104945] border-[#9EC7C0]',
    analytical_derived: 'bg-[#F0EBE4] text-[#17645F] border-[#D6CBC0]',
    idle: 'bg-[#F3EEE8] text-[#7D8C89] border-[#E2D9CE]',
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${styles[key] || 'bg-[#ECE5DC] text-[#364B48] border-[#D8CEC2]'}`}>
      {v.replace(/_/g, ' ')}
    </span>
  )
}

export const DisclaimerBanner: React.FC<{ text: string; tone?: 'info' | 'amber' }> = ({
  text,
  tone = 'info',
}) => (
  <div
    className={`px-4 py-2.5 rounded-xl border text-xs leading-relaxed ${
      tone === 'amber'
        ? 'bg-[#FFEBE5]/80 border-[#FF6845]/35 text-[#7F2713]'
        : 'bg-[#E4F0EE]/85 border-[#BCD6D2] text-[#163633]'
    }`}
  >
    {text}
  </div>
)

export const EmptyState: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="card p-10 text-center">
    <h3 className="text-sm font-semibold text-[#162826]">{title}</h3>
    <p className="text-sm text-[#647572] mt-1 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
)
