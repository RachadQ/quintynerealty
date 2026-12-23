export const BUSINESS_ACTIVITIES = [
  ['vending_machine', 'Vending machines'],
  ['third_party_sales', 'Third-party sales'],
  ['rentals', 'Rentals'],
  ['other', 'Other'],
]

export const normalizeBusinessActivity = value =>
  value?.startsWith('custom_') || BUSINESS_ACTIVITIES.some(([id]) => id === value) ? value : 'other'
