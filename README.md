# Support ticket inbox

An agent opening the inbox sees open and in-progress tickets together, with urgent issues first. I chose oldest first within each priority so agents can work down the queue without newer requests continually pushing older ones back. A steady stream of urgent tickets can still delay lower priorities.

## Run locally

Use Node.js 24.12 or newer and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173) or the address Vite prints. Vite forwards `/api` to Fastify on port 3100. Node includes SQLite and may print an experimental warning on 24.12.

The first run puts 20 fictional tickets in `tickets.sqlite`. Edits survive a restart. For a fresh inbox, stop the app and run `DB_PATH=demo.sqlite npm run dev` with a new filename. This local demo has no sign-in, so use fictional customer details.

## Try a priority correction

1. Click **New ticket**. Use `sam@studio.example`, the subject `Billing question` and the description `I think I was charged twice for my subscription.`
2. Create the ticket. It opens as **Urgent** because of “charged twice”.
3. Suppose the agent confirms the second entry is a pending hold. Change the priority to **Medium**, add the tag `billing` and click **Save changes**.
4. Mark it **Resolved** and save. It leaves the Active queue. Filter by **Resolved** and search for `billing subscription`. One word matches the subject and the other matches the description.
5. Change the status back to **Open**, save and switch to **Active**. The ticket still has the agent's priority and tag.

The [API tests](server/tests/inbox.test.ts) cover this same sequence.

## How priority works

The [classifier](server/classify.ts) runs once on creation, including for seed tickets. It checks the subject and description separately. The first matching row wins. Matching ignores case, repeated whitespace and straight versus curly apostrophes.

| Initial priority | Matching words or phrases |
| --- | --- |
| Urgent | outage, service is down, nobody can log in, charged twice, duplicate charge, data loss |
| High | can't log in, cannot log in, unable to sign in, locked out, payment failed, export failed |
| Low | feature request, copy of my invoice, invoice copy, documentation typo |
| Medium | No match |

I chose signals about the actual problem. “ASAP” alone gets Medium. Simple rules are easy to inspect, but “no outage” still triggers Urgent. That's why agents can override the result and later edits leave it alone.

## Design decisions

- **Storage.** One [SQLite table](server/schema.sql) holds a prefixed UUID, customer email, subject, body, creation time, status, priority and tags. Time is stored in Unix milliseconds and returned as a UTC string. Tags are trimmed, lowercased and deduplicated. A JSON array works here because agents edit tags on one ticket at a time and never query them independently.
- **API.** [Fastify](server/app.ts) serves four routes. `GET /api/tickets` returns summaries and a cursor. `POST /api/tickets` creates a ticket. `GET` and `PATCH` on `/api/tickets/:id` return the full ticket, including body and tags. The UI requests `status=active` explicitly. Omitting status includes resolved tickets. Search requires every term to appear in either text field and handles ASCII case differences.
- **Editing.** [React](client/src/TicketForm.tsx) keeps a local draft until Save. The form and API share [content checks](shared/tickets.ts), and Fastify also checks incoming JSON types and allowed fields. [Parameterized SQL](server/repository.ts) updates only the submitted fields. Two agents editing different fields preserve each other's changes. For the same field, the last write wins.
- **Fetching.** One [React hook](client/src/useInbox.ts) handles queue reads, filters and page history with Fetch. It cancels obsolete requests when filters change. With one inbox and an explicit refresh, I kept caching out of scope.

## Verification

| Command | What it does |
| --- | --- |
| `npm test` | Runs 17 Vitest tests covering priority rules, API errors, persistence, filtering and pagination with isolated SQLite databases |
| `npm run build` | Type-checks the client and server and builds the React frontend |
| `npm run benchmark` | Generates 100,000 tickets in memory, prints query plans and timings, and checks every page against an independent sort |

### Stretch goal — sorting and pagination at 100,000 tickets

The UI shows 10 rows per page. The API defaults to 50. Each [cursor](server/pagination.ts) records the last displayed priority, creation time and ID. The ID breaks ties when tickets arrive in the same millisecond. The server reads up to four priority groups in order, letting SQLite seek into the `(priority, created_at, id)` index. A priority edit can move a ticket between pages, so saving or refreshing returns to page one.

The [benchmark](server/benchmark.ts) verified all 100,000 IDs across 2,000 pages on a fixed dataset. These are median SQLite repository times from 15 runs after warm-up on an Apple M2 with Node 24.12 and SQLite 3.50.4. The deep page uses a known cursor. HTTP and rendering time are excluded.

| Query | Before index | With index |
| --- | ---: | ---: |
| First active page | 7.28 ms | 0.13 ms |
| Active page after 60,000 matches | 6.87 ms | 0.13 ms |
| Text search with no matches | 85.95 ms | 81.97 ms |

The index removes the temporary sort. An unsuccessful substring search still has to read every candidate's text.

## With another day

I'd first add a revision check so a second agent sees a conflict and can keep their draft. I'd also automate the browser workflow above, especially switching tickets with unsaved edits.

## Time and AI use

About 1½ hours overall, including roughly an hour of planning, an initial build under 30 minutes and a review pass. I used Codex to explore design choices, generate and revise the implementation and sample data, write tests, check browser workflows, run benchmarks and edit this README.
