import type { DatabaseSync } from 'node:sqlite'
import type { Status } from '../shared/tickets.ts'
import { insertTicket } from './repository.ts'

// Minutes before the first run, status, email, subject, message and tags.
const samples: [number, Status, string, string, string, string[]][] = [
  [
    138,
    'open',
    'maya@northstar.example',
    'Production API returning 503 errors',
    'Hi team,\n\nEvery request to the production API has been returning a 503 error since our last sync. The service is down for all of our customers and orders are starting to back up.\n\nCould you check whether there’s an incident on your end? We haven’t changed our integration.\n\nThanks,\nMaya',
    ['api', 'production', 'outage'],
  ],
  [
    86,
    'in_progress',
    'daniel@forma.example',
    'Charged twice for annual subscription',
    'We have two settled transactions for our annual plan on the same card. Can you reverse the extra one before our books close?',
    ['billing', 'refund'],
  ],
  [
    18,
    'open',
    'ops@fieldwork.example',
    'Workspace unavailable for entire team',
    'Nobody can log in to our workspace. We see a blank screen after signing in with Google. All three of our offices are affected.',
    ['access', 'sso'],
  ],
  [
    320,
    'in_progress',
    'alex@brightline.example',
    'Unable to sign in after password reset',
    'I used the reset link and got a success message. The sign-in page keeps sending me back to the reset form. Can you help?',
    ['access'],
  ],
  [
    240,
    'open',
    'sarah@atlas.example',
    'Monthly report export failed',
    'The March revenue report stops at 80% when I try to download it as CSV. Smaller ranges still work.',
    ['reports', 'csv'],
  ],
  [
    240,
    'open',
    'ben@meadow.example',
    'Admin locked out of account',
    'My old phone had the authenticator. I am the only administrator for Meadow. How do I recover access?',
    ['access', 'mfa'],
  ],
  [
    109,
    'open',
    'lee@orbit.example',
    'Payment failed on renewal',
    'Our bank says the card is active. Can you confirm which billing address you have on file?',
    ['billing'],
  ],
  [
    20,
    'resolved',
    'ana@willow.example',
    'Sandbox outage this morning',
    'The sandbox is responding again. We can finish the demo now, thanks!',
    ['sandbox'],
  ],
  [
    1660,
    'in_progress',
    'mia@vista.example',
    'Slack notifications arriving twice',
    'Each new order is posted twice to the same Slack channel. It started after we reconnected the app.',
    ['integrations'],
  ],
  [
    1100,
    'open',
    'jo@studio.example',
    'Change the billing contact',
    'Please send future invoices to our finance team. Can I change the recipient without changing the owner?',
    ['billing'],
  ],
  [
    782,
    'open',
    'remi@canopy.example',
    'Question about workspace roles',
    'Is there a role that allows a contractor to view a report without downloading the customer list?',
    ['permissions'],
  ],
  [
    496,
    'in_progress',
    'kim@loomis.example',
    'Missing columns in CSV download',
    'Two custom fields are visible in the dashboard but missing from our CSV. Is there a setting I missed?',
    ['reports'],
  ],
  [
    290,
    'open',
    'help@acorn.example',
    'Webhook retry schedule',
    'How often do you retry a webhook after a timeout? We are planning maintenance this weekend.',
    ['api'],
  ],
  [
    122,
    'open',
    'eve@stride.example',
    'New teammate invitation pending',
    'Our analyst checked the spam folder and still has no invitation. Can we resend it?',
    [],
  ],
  [
    4500,
    'open',
    'noah@delta.example',
    'Invoice copy for last quarter',
    'Could you send another PDF for April? Our accountant can only see the most recent invoice.',
    ['billing'],
  ],
  [
    3000,
    'open',
    'liz@quill.example',
    'Feature request for saved filters',
    'I would love to save a different set of filters for each region we cover.',
    ['feedback'],
  ],
  [
    2010,
    'open',
    'amir@cedar.example',
    'Documentation typo in API guide',
    'The example response in the quick start says createdAt but the API returns created_at.',
    ['docs'],
  ],
  [
    1000,
    'resolved',
    'amy@peak.example',
    'Cannot log in from Safari',
    'Clearing my site data fixed the login issue. You can close this ticket.',
    ['browser'],
  ],
  [
    3110,
    'resolved',
    'leo@fern.example',
    'Update company name on invoices',
    'We changed our legal name and need it reflected on our next invoice.',
    ['billing'],
  ],
  [
    1215,
    'resolved',
    'tara@paper.example',
    'Feature request for dark mode',
    'Found the appearance setting in my profile. Thanks for pointing that out!',
    ['feedback'],
  ],
]

export function seed(db: DatabaseSync) {
  if (db.prepare('SELECT 1 FROM tickets LIMIT 1').get()) return
  const now = Date.now()
  db.exec('BEGIN')
  try {
    for (const [minutes, status, customer_email, subject, body, tags] of samples) {
      insertTicket(db, { customer_email, subject, body, tags }, now - minutes * 60_000, status)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
