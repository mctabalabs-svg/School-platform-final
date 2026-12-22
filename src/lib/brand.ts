/**
 * Product branding and commercial copy, in one place so it is easy to change.
 * Prices are placeholders — set them to your real commercial terms before launch.
 */
export const BRAND = {
  name: 'Schoolhouse',
  tagline: 'Run your whole school from one place.',
  supportEmail: 'hello@schoolhouse.app',
  supportPhone: '+254 700 000 000',
  trialDays: 30,
};

export const PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    price: 'KES 100',
    unit: 'per learner / term',
    blurb: 'Everything a growing school needs to go paperless.',
    features: ['Students, guardians & admissions', 'Attendance & timetables', 'Gradebook & CBC report cards', 'Fees, invoices & receipts', 'Parent & student portal', 'Email support'],
    cta: 'Start free trial',
    highlighted: false,
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 'KES 150',
    unit: 'per learner / term',
    blurb: 'For schools that want payments, messaging and operations.',
    features: ['Everything in Starter', 'M-Pesa STK push fee collection', 'Bulk SMS to parents', 'Library, transport & boarding', 'Discipline & clinic records', 'Priority onboarding & support'],
    cta: 'Start free trial',
    highlighted: true,
  },
  {
    id: 'enterprise',
    name: 'Groups & districts',
    price: 'Custom',
    unit: 'multi-campus pricing',
    blurb: 'For school groups, foundations and county programmes.',
    features: ['Everything in Growth', 'Multiple campuses', 'Dedicated success manager', 'Data migration from your old system', 'Custom integrations', 'Service-level agreement'],
    cta: 'Talk to us',
    highlighted: false,
  },
];
