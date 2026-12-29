import type { Priority } from '../shared/tickets.ts'

// First match wins across both fields. Check all explicit signals, including
// low-priority requests, before falling back to medium for unknown issues.
const rules: [Priority, RegExp][] = [
  ['urgent', /\b(outage|service is down|nobody can log in|charged twice|duplicate charge|data loss)\b/i],
  [
    'high',
    /\b(can't log in|cannot log in|unable to sign in|locked out|payment failed|export failed)\b/i,
  ],
  ['low', /\b(feature request|copy of my invoice|invoice copy|documentation typo)\b/i],
]

/** Assign the initial priority. Later edits preserve the agent's judgement. */
export function classify(subject: string, body: string): Priority {
  // Match separately so a phrase cannot start in the subject and end in the body.
  const parts = [subject, body].map((text) => text.replace(/’/g, "'").replace(/\s+/g, ' '))
  for (const [priority, pattern] of rules) {
    if (parts.some((part) => pattern.test(part))) return priority
  }
  return 'medium'
}
