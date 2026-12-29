# Support ticket inbox

A shared inbox for support agents to find urgent requests, correct priorities and resolve tickets. The default **Active** view keeps open and in-progress work together.

**Urgent** shows the number of unresolved urgent tickets across all pages, even during a search. Click it to clear filters and open that queue. The count refreshes after saves, on window focus and every 30 seconds while visible. Background checks leave the list and draft in place. A dash means the count is unavailable.

## Run locally

Use Node.js 24.12+ and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173) or the URL Vite prints. The first run creates `tickets.sqlite` with 20 sample tickets. Edits persist. This demo has no sign-in, so use fictional data.

<details>
<summary>Try a priority correction</summary>

1. Create a ticket with `sam@studio.example`, the subject `Billing question` and the description `I was charged twice for my subscription.` It starts as **Urgent**.
2. After confirming a pending hold, change the priority to **Medium**, add the tag `billing` and save.
3. Resolve it. It leaves **Active**. Find it under **Resolved** by searching for `billing subscription`.
4. Reopen it and switch back to **Active**. The [priority correction and tag](server/tests/inbox.test.ts) survive both status changes.

</details>

## Triage decisions

### Which ticket comes first?

I used [TeamDynamix](https://solutions.teamdynamix.com/TDClient/1965/Portal/KB/Article/22108/Managing-Ticketing-Service-Level-Agreements-SLAs) at ITS for over two years. As a Consultant 2, I tracked first-response and resolution deadlines. Urgent tickets always came first. During peak periods, an overdue Low ticket could jump ahead of a High ticket that still had time left.

Without agreed deadlines, I chose **Urgent → High → Medium → Low**, oldest first within each group. Routine requests can slip during a rush. Agents can choose **Oldest first** to review the backlog or **Newest first** for arrivals.

### How is priority assigned?

I interpreted `priority: null` in the sample as the state before classification. The API rejects client-supplied priorities on creation. The [classifier](server/classify.ts) checks the subject and body separately for whole words and phrases, ignoring case. The first matching row wins.

| Initial priority | Matching words or phrases |
| --- | --- |
| Urgent | outage, service is down, nobody can log in, charged twice, duplicate charge, data loss |
| High | can't log in, cannot log in, unable to sign in, locked out, payment failed, export failed |
| Low | feature request, copy of my invoice, invoice copy, documentation typo |
| Medium | No match |

“ASAP” alone gets Medium. “No outage” still triggers Urgent, while “Every user gets a 503” falls back to Medium. The rules run only on creation so agents can correct mistakes without a later status change undoing their work.

### Finding and updating tickets

- **Search** accepts a full or short ticket ID. For text, every term must match somewhere in the subject, body or tags. Terms can match across fields.
- **[Save changes](client/src/TicketForm.tsx)** sends edited fields together. Autosaving Resolved could remove the ticket from Active before the agent finishes tagging it. Failed saves preserve the draft. If two agents edit the same field, the last save wins.

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript<br/>Tailwind CSS"] <-->|Fetch| Vite["Vite dev server<br/>localhost:5173"]
    Vite <-->|"/api"| API["Fastify on Node.js<br/>localhost:3100"]
    API <-->|"Parameterized SQL"| DB[("SQLite<br/>tickets.sqlite")]
```

- **React and Vite.** A split view keeps the queue visible while agents read or create tickets. On phones, Back restores the filtered list.
- **Node.js over Python.** React already needed JavaScript tooling. TypeScript on both sides lets the form and API [share validation rules](shared/tickets.ts).
- **Fastify over Express.** Built-in request validation and testing let me verify that invalid updates leave the stored ticket unchanged.
- **SQLite over Postgres.** A local file keeps setup simple. I'd revisit Postgres if simultaneous writes became a bottleneck.
- **SQL over an ORM.** With one table, [parameterized SQL](server/repository.ts) made the ordering easy to inspect. I maintain the mapping between rows and TypeScript types myself.

## Data model

At ITS, missing dates could hide aging tickets. The server sets `created_at` on every [ticket](server/schema.sql) and preserves it on reopening.

| Field | SQLite type | Meaning |
| --- | --- | --- |
| `id` | TEXT | Primary key, a UUID prefixed with `t_` |
| `customer_email` | TEXT | Customer's email address |
| `subject`, `body` | TEXT | Original report, limited to 200 and 10,000 characters respectively |
| `created_at` | INTEGER | Unix milliseconds, returned as a UTC string by the API |
| `status` | TEXT | `open` (initial), `in_progress` or `resolved` |
| `priority` | TEXT | `urgent`, `high`, `medium` or `low` |
| `tags` | TEXT | JSON array, initially `[]` if omitted. Tags are trimmed, lowercased and deduplicated |

Storing tags on each ticket simplifies edits, but listing suggestions scans the table.

## API

| [Route](server/app.ts) | Behaviour |
| --- | --- |
| `GET /api/tickets` | Returns summaries and `next_cursor`. Accepts `status`, `priority`, `q`, `sort`, `limit` and `cursor`. |
| `GET /api/tickets/urgent-count` | Counts open and in-progress urgent tickets across the entire inbox. |
| `GET /api/tickets/:id` | Returns the full ticket including body and tags. |
| `POST /api/tickets` | Accepts `customer_email`, `subject`, `body` and optional `tags`. Returns `201` and a `Location` header. |
| `PATCH /api/tickets/:id` | Updates `status`, `priority` or `tags` together or separately. `tags: []` clears tags. |
| `GET /api/tags` | Lists distinct tags in use. |

The inbox requests `status=active`. Omit `status` for all tickets. Invalid fields reject the whole update with `400`.

## Stretch goal — browsing 100,000 tickets

At 300 requests a day, the inbox would reach 100,000 tickets in under a year. I chose pagination over deployment or AI suggestions to test how well agents could browse that backlog.

Offset pagination supports page jumps but requires skipping earlier matches. A [cursor](server/pagination.ts) lets SQLite resume from the last priority, creation time and ID. The ID breaks timestamp ties. Priority changes can move tickets between pages, so saving returns to page one.

The [benchmark](server/benchmark.ts) compared 2,000 priority-ordered pages against an independent sort of the same fixed dataset. **All 100,000 IDs matched in order.** The indexes removed the extra sort, but an unsuccessful search still checked every candidate’s text and tags.

| Query | Without ordering indexes | With ordering indexes |
| --- | ---: | ---: |
| First active page | 8.168 ms | 0.195 ms |
| Newest active tickets | 34.987 ms | 0.177 ms |
| Active page after 60,000 matches | 7.689 ms | 0.189 ms |
| Text search with no matches | 125.335 ms | 119.480 ms |

*Median of 15 runs after warm-up, 50 tickets per page, Apple M2, Node 24.12, SQLite 3.50.4. One reader, in-memory SQLite, known cursor for the deep page. Excludes HTTP and rendering.*

## How I tested the inbox

**Automated tests.** `npm test` runs 23 [Vitest cases](server/tests/inbox.test.ts). I tested the classifier directly and sent requests through Fastify against fresh in-memory SQLite databases. One test adds an outage to a backlog of 300 High tickets. It must appear first, stay in Active while in progress, then leave Active and remain searchable under Resolved. Other cases cover the global urgent count, invalid writes, priority corrections and page boundaries.

**Browser checks.** In Chromium, I used Playwright to verify that a new outage updated the count without disturbing a filtered queue or unsaved draft. With 15 urgent tickets, the shortcut showed 10 on page one and 5 on page two. I also checked mobile navigation and recovery from a failed count request. These browser checks ran locally and are separate from `npm test`.

**Build and performance.** `npm run build` type-checks the app and builds the frontend. `npm run benchmark` generates a separate dataset, prints SQLite query plans and timings, and checks page order. It measures one reader, so it doesn't establish how many agents can work concurrently.

## With another day

At ITS, a ticket waiting on a customer looked just like one waiting on us. The distinction was buried in a note.

I'd add **Waiting for customer** with a required follow-up date. The ticket would return to Active when due and stay visible until someone followed up. I'd check that a Friday follow-up still appears on Monday even if nobody opened the inbox all weekend.

**Deadline-based triage.** I'd build on the approach we used at ITS and the [SLA-based views in Zendesk](https://support.zendesk.com/hc/en-us/articles/5604663490458-Using-SLA-policies). My proposed internal resolution targets would be:

| Priority | Target from creation |
| --- | ---: |
| Urgent | 4 hours |
| High | 12 hours |
| Medium | 24 hours |
| Low | 72 hours |

I'd confirm these targets with the support team. Urgent tickets would always come first, with the rest ordered by their earliest resolution deadline. A Low ticket that's been open for 74 hours would come ahead of a High ticket created an hour ago. This helps older requests receive attention during a backlog.

For a fixed policy, SQLite could calculate `deadline_at` as a virtual generated column using creation time and priority. I'd keep the clock running while a ticket is in progress, use amber for the final hour and red for overdue tickets, and expose the deadline in a tooltip. Reopening would retain the original creation time. I'd update the cursor and index for this ordering and rerun the 100,000-ticket benchmark. First-response targets would need separate tracking of actual customer replies.

**Ownership and handoffs.** At ITS we manually claimed tickets, and senior consultants sometimes took over sensitive cases. I'd add agent assignment and a database update that allows only one agent to claim an unassigned ticket. A version check on edits would also prevent agents from unknowingly overwriting each other's changes.

I'd start with the follow-up workflow in the extra day, then prototype deadline ordering. Ownership and conflict protection would be the next step as the shared inbox grows. If the additional fields and entities make database mappings harder to maintain, I'd evaluate Drizzle for typed queries and migrations.

## Time and AI use

I spent about **3½ hours** on design, implementation, testing and review.

**Implementation.** I made the product and architecture decisions after exploring alternatives with Codex using Matt Pocock’s `grill-me` approach. Codex generated and revised code, wrote tests, ran benchmarks and helped edit this README.

**Frontend design.** I used Codex’s `design-taste-frontend` skill to review the [OmniLynx site](https://www.omnilynx.ai/) and its stylesheet. I adapted its Manrope headings, Inter body text and teal palette for a denser inbox, with 14px controls and 15px ticket subjects on desktop. [shadcn/ui’s combobox](https://ui.shadcn.com/docs/components/combobox) informed the [custom React tag picker](client/src/TagPicker.tsx).

**Review.** Two Codex agents checked requirements and code quality separately. One caught stale ticket details after a refresh. I used Superpowers and Playwright to verify the fix across two tabs while preserving unsaved edits.
