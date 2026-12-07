// Sample sign-ins for the demo UI and the dev server (vite.config.js). The real API does not know them
// unless an account is created for them, so in production they cannot change any bot.
export const DEMO_USERS = [
  {
    role:     'admin',
    roleLabel:'Admin',
    name:     'Deepak Kumar',
    email:    'admin@acmecorp.com',
    phone:    '9876543210',
    password: 'admin123',
    initials: 'DK',
    color:    '#0066ff',
    desc:     'Full platform access — manage bots, analytics, billing & team',
    // Where the business is based — used to pre-fill billing details (street and PIN are still asked).
    workspace:{ name: 'Acme Corp', plan: 'Pro', city: 'Mumbai', stateCode: '27' },
    creditBalance: 4250,
  },
  {
    role:     'supervisor',
    roleLabel:'Supervisor',
    name:     'Priya Das',
    email:    'priya@acmecorp.com',
    password: 'super123',
    initials: 'PD',
    color:    '#8B5CF6',
    desc:     'Team oversight — analytics, broadcasts & conversation management',
    workspace:{ name: 'Acme Corp', plan: 'Pro' },
    creditBalance: 0,
  },
  {
    role:     'agent',
    roleLabel:'Agent',
    name:     'Rahul Mehta',
    email:    'rahul@acmecorp.com',
    password: 'agent123',
    initials: 'RM',
    color:    '#22C55E',
    desc:     'Handle conversations & manage contacts',
    workspace:{ name: 'Acme Corp', plan: 'Pro' },
    creditBalance: 0,
  },
]
