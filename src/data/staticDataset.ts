export interface StaticRole {
  name: 'Administrator' | 'Financial Investigator' | 'Compliance Reviewer'
  description: string
  permissions: string[]
}

export interface StaticUserRecord {
  id: number
  email: string
  full_name: string
  password: string
  role_name: StaticRole['name']
  department: string
  is_active: boolean
  created_at: string
}

export interface RawTransaction {
  transaction_id: string
  timestamp: string
  sender_account: string
  receiver_account: string
  amount: number
  currency: string
  transaction_type: string
  channel: string
  category: string
  location: string
  description: string
}

export interface ComplianceRuleSeed {
  id: number
  rule_code: string
  name: string
  description: string
  category: string
  rule_type:
    | 'large_transaction'
    | 'rapid_transfers'
    | 'fan_out'
    | 'circular_movement'
    | 'high_frequency'
    | 'transaction_splitting'
  threshold_config: Record<string, any>
  severity: 'low' | 'medium' | 'high' | 'critical'
  is_enabled: boolean
  is_demo_rule: boolean
  reference_note: string
  created_at: string
  updated_at: string
}

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  Administrator: [
    'transactions:upload',
    'transactions:read',
    'detection:run',
    'investigations:create',
    'investigations:start',
    'investigations:assign',
    'investigations:decide',
    'compliance:manage',
    'audit:read',
    'users:manage',
    'reports:generate',
  ],
  'Financial Investigator': [
    'transactions:upload',
    'transactions:read',
    'detection:run',
    'investigations:create',
    'investigations:start',
    'investigations:decide',
    'audit:read',
    'reports:generate',
  ],
  'Compliance Reviewer': [
    'transactions:read',
    'investigations:decide',
    'compliance:manage',
    'audit:read',
    'reports:generate',
  ],
}

export const DEFAULT_USERS: StaticUserRecord[] = [
  {
    id: 1,
    email: 'admin@finagent.ai',
    full_name: 'Arjun Mehta',
    password: 'Admin@123',
    role_name: 'Administrator',
    department: 'Platform Security & Governance',
    is_active: true,
    created_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 2,
    email: 'investigator@finagent.ai',
    full_name: 'Priya Nair',
    password: 'Investigate@123',
    role_name: 'Financial Investigator',
    department: 'Financial Crime Investigation Unit',
    is_active: true,
    created_at: '2026-12-01T08:05:00Z',
  },
  {
    id: 3,
    email: 'compliance@finagent.ai',
    full_name: 'Rohan Deshmukh',
    password: 'Compliance@123',
    role_name: 'Compliance Reviewer',
    department: 'Policy & Compliance Assurance',
    is_active: true,
    created_at: '2026-12-01T08:10:00Z',
  },
]

export const SYNTHETIC_ACCOUNTS: Record<string, [string, string, string]> = {
  'ACC-001': ['Kiran Trading Pvt Ltd', 'business', 'Apex Synthetic Bank'],
  'ACC-002': ['Meridian Logistics LLP', 'business', 'National Demo Bank'],
  'ACC-003': ['Solstice Digital Services', 'business', 'Metro Commercial Bank'],
  'ACC-004': ['Vanguard Supply Co', 'business', 'Apex Synthetic Bank'],
  'ACC-005': ['Northstar Retail Ventures', 'business', 'Civic Trust Bank'],
  'ACC-006': ['Aether Tech Solutions', 'business', 'Metro Commercial Bank'],
  'ACC-007': ['Orion Holdings Group', 'corporate', 'Global Demo Bank'],
  'ACC-008': ['Vertex Consulting Partners', 'business', 'Civic Trust Bank'],
  'ACC-009': ['Pulse Healthcare Clinic', 'business', 'National Demo Bank'],
  'ACC-010': ['Harbor Foods Exports', 'business', 'Apex Synthetic Bank'],
  'ACC-011': ['R. Sharma (Individual)', 'personal', 'Metro Commercial Bank'],
  'ACC-012': ['N. Kapoor (Individual)', 'personal', 'National Demo Bank'],
  'ACC-013': ['S. Verma (Individual)', 'personal', 'Civic Trust Bank'],
  'ACC-014': ['M. Iyer (Individual)', 'personal', 'Apex Synthetic Bank'],
  'ACC-015': ['P. Kulkarni (Individual)', 'personal', 'Global Demo Bank'],
  'ACC-016': ['D. Chatterjee (Individual)', 'personal', 'Metro Commercial Bank'],
  'ACC-101': ['Horizon Shell Imports', 'business', 'Offshore Demo Bank'],
  'ACC-102': ['Delta Bridge Capital', 'corporate', 'Global Demo Bank'],
  'ACC-103': ['Crestline Clearing Hub', 'corporate', 'Offshore Demo Bank'],
  'ACC-104': ['Obsidian Trade Links', 'business', 'Apex Synthetic Bank'],
  'ACC-105': ['Zephyr Quick Payments', 'business', 'Metro Commercial Bank'],
  'ACC-201': ['Mule-Sim Alpha Wallet', 'personal', 'Digital Wallet Demo'],
  'ACC-202': ['Mule-Sim Beta Wallet', 'personal', 'Digital Wallet Demo'],
  'ACC-203': ['Mule-Sim Gamma Wallet', 'personal', 'Digital Wallet Demo'],
  'ACC-204': ['Mule-Sim Delta Wallet', 'personal', 'Digital Wallet Demo'],
  'ACC-205': ['Mule-Sim Epsilon Wallet', 'personal', 'Digital Wallet Demo'],
  'ACC-301': ['Loop-A Enterprises', 'business', 'Global Demo Bank'],
  'ACC-302': ['Loop-B Distributors', 'business', 'Offshore Demo Bank'],
  'ACC-303': ['Loop-C Brokerage', 'business', 'Civic Trust Bank'],
  'ACC-304': ['Loop-D Holdings', 'corporate', 'National Demo Bank'],
}

export const DEFAULT_COMPLIANCE_RULES: ComplianceRuleSeed[] = [
  {
    id: 1,
    rule_code: 'DEMO-RULE-001',
    name: 'Large Transaction Threshold',
    description:
      'Flags transfers exceeding the configured single-transaction threshold value or significantly above account baseline.',
    category: 'value_monitoring',
    rule_type: 'large_transaction',
    threshold_config: { amount_threshold: 300000, currency: 'INR', baseline_multiplier: 3.5 },
    severity: 'high',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration rule (not an official regulatory threshold). Adjust in Compliance Intelligence.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 2,
    rule_code: 'DEMO-RULE-002',
    name: 'Rapid Multiple Transfers',
    description:
      'Identifies accounts executing multiple outgoing transfers within a short rolling time window.',
    category: 'velocity_monitoring',
    rule_type: 'rapid_transfers',
    threshold_config: { min_count: 3, window_minutes: 15 },
    severity: 'high',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration velocity rule for investigation triage. Not a statutory mandate.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 3,
    rule_code: 'DEMO-RULE-003',
    name: 'Multi-Account Fan-Out / Pass-Through',
    description:
      'Flags accounts sending funds to many distinct beneficiary accounts or rapidly forwarding incoming funds.',
    category: 'network_monitoring',
    rule_type: 'fan_out',
    threshold_config: { min_distinct_receivers: 4, window_hours: 48 },
    severity: 'medium',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration graph rule. High fan-out may also occur in legitimate payroll or vendor disbursements.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 4,
    rule_code: 'DEMO-RULE-004',
    name: 'Circular Money Movement',
    description:
      'Detects directed cycles where funds travel through a chain of accounts and return toward the originating account.',
    category: 'network_monitoring',
    rule_type: 'circular_movement',
    threshold_config: { min_cycle_length: 3, max_cycle_length: 6 },
    severity: 'critical',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration cycle-detection rule. Requires human review to verify commercial legitimacy.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 5,
    rule_code: 'DEMO-RULE-005',
    name: 'Unusual Transaction Frequency',
    description:
      'Flags accounts whose daily or period transaction count significantly exceeds the dataset median.',
    category: 'behavioral_monitoring',
    rule_type: 'high_frequency',
    threshold_config: { min_transactions_24h: 5, spike_multiplier: 3.0 },
    severity: 'medium',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration frequency rule based on internal transaction data.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 6,
    rule_code: 'DEMO-RULE-006',
    name: 'Repeated Transaction Splitting',
    description:
      'Flags repeated transfers just below the single-transaction threshold executed within a defined window.',
    category: 'structuring_indicator',
    rule_type: 'transaction_splitting',
    threshold_config: {
      target_threshold: 300000,
      lower_ratio: 0.6,
      upper_ratio: 0.99,
      min_count: 3,
      window_hours: 24,
    },
    severity: 'high',
    is_enabled: true,
    is_demo_rule: true,
    reference_note:
      'Configurable demonstration splitting indicator rule. Never confirms intent or illegality without human investigation.',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
  },
]
