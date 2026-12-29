<img width="1467" height="796" alt="Screenshot 2026-12-29 at 1 50 16 PM" src="https://github.com/user-attachments/assets/8ba9b385-f2cf-4a08-a6a0-5752ffb3eb30" />

# Support ticket inbox

A shared inbox for support agents to find urgent requests, correct priorities and resolve tickets.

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

A lot of architectural and UI decisions I made came directly from my experience working as a Technology Consultant 2 @ UofM ITS for over 2 years. Our department used [TeamDynamix](https://solutions.teamdynamix.com/TDClient/1965/Portal/KB/Article/22108/Managing-Ticketing-Service-Level-Agreements-SLAs) as our main ticketing platform of choice, and I also was able to get very familiar with other popular alternatives like Zendesk as well.

### Which ticket comes first?

When working as a technology consultant 2, part of my job was tracking first-response and resolution deadlines for tickets. The first-response target was about how quickly we acknowledged a customer's request. The resolution target was about how quickly we actually solved their problem.

Urgent tickets always came first. During peak periods, an overdue Low ticket could jump ahead of a High ticket that still had time left.

I initially considered bringing that same approach into this app. I'd calculate a deadline by adding a resolution target to each ticket's creation time, keep Urgent tickets at the top, and sort all remaining requests by their deadline. For example, a Low ticket approaching its 72-hour target could come before a High ticket that had just been created.

The calculation itself is simple. The harder part is agreeing on the rules around it. Should the deadline change when an agent corrects a ticket's priority? Should the clock continue while we wait for a customer? Should weekends count? The brief gives us priority levels but leaves these policies open. I'd want to agree on them with the support team before treating the deadlines as commitments.

There was also a database consideration. I wanted to support browsing 100,000 tickets without loading them all into the browser. Priority groups and creation times give SQLite a straightforward indexed ordering. Deadline-based sorting would also work with an indexed calculated deadline, but I'd need to change the pagination cursor and verify that tickets with the same deadlines or changing priorities are handled correctly. I chose to spend the assignment's time testing the simpler ordering and the core triage workflow.

The default inbox therefore uses **Urgent → High → Medium → Low**, oldest first within each group. I also added an urgent counter that stays visible even when an agent is searching or looking at another priority. Routine requests can still slip during a rush, so agents can choose **Oldest first** to review the backlog or **Newest first** for recent arrivals.

### How is priority assigned?

I interpreted `priority: null` in the sample starting data as the state of the ticket before classification. I wanted every saved ticket to have a place in the queue, so the API rejects client-supplied priorities on creation and SQLite requires a valid priority. I kept the rules small and based them on the reported impact. The [classifier](server/classify.ts) checks the subject and body separately for whole words and phrases, ignoring case. The first matching row wins.

| Initial priority | Matching words or phrases |
| --- | --- |
| Urgent | outage, service is down, nobody can log in, charged twice, duplicate charge, data loss |
| High | can't log in, cannot log in, unable to sign in, locked out, payment failed, export failed |
| Low | feature request, copy of my invoice, invoice copy, documentation typo |
| Medium | No match |

Customers often describe their own requests as urgent, even when they are asking a routine question. That's why “ASAP” alone gets Medium. The rules can misread context. “No outage” still triggers Urgent, while “Every user gets a 503” falls back to Medium. I run the rules only on creation so agents can correct mistakes without a later status change undoing their work.

### Finding and updating tickets

An agent looking for a previous issue may remember a few words from the conversation or have a ticket ID from a colleague. I wanted search to work with both. For a text search such as `billing subscription`, every term must match somewhere in the subject, body or tags, even across separate fields. This keeps results relevant without requiring the agent to remember the exact wording. A full or short ticket ID also works, and the filters apply across the entire dataset before pagination.

I chose an explicit **[Save changes](client/src/TicketForm.tsx)** action because an agent might want to update a ticket's tags and priority before resolving it. Autosaving each change could remove a newly resolved ticket from the Active queue before they finish. Saving sends the edited fields together, and failed saves preserve the draft. If two agents edit the same field, the last save wins.

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript<br/>Tailwind CSS"] <-->|Fetch| Vite["Vite dev server<br/>localhost:5173"]
    Vite <-->|"/api"| API["Fastify on Node.js<br/>localhost:3100"]
    API <-->|"Parameterized SQL"| DB[("SQLite<br/>tickets.sqlite")]
```

- **React and Vite.** A split view keeps the queue visible while agents read or create tickets. On phones, Back restores the filtered list.
- **Node.js over Python.** React already needed JavaScript tooling. TypeScript on both sides lets the form and API [share validation rules](shared/tickets.ts).
- **Fastify over Express.** Both frameworks would work for this API. Since the brief specifically asks for clear errors and automated tests, I chose Fastify for its built-in request validation and testing. I can define the fields and values an endpoint accepts, then test a request against the actual API and database without starting a web server. With Express, I'd typically bring in separate libraries for validation and API testing.
- **SQLite over Postgres.** The main operations are reading a queue and making small updates to individual tickets. A SQLite file gives me persistent storage without asking reviewers to install and configure a separate database server. SQLite handles one writer at a time, so I'd reconsider Postgres if simultaneous ticket updates became a bottleneck or if the application needed to run across multiple servers.
- **SQL over an ORM.** I considered using Drizzle to simplify database access and manage schema changes. With a single ticket table and a handful of queries, I preferred writing [parameterized SQL](server/repository.ts) directly. I could see exactly how the search, ordering and pagination queries worked and measure their performance against SQLite's query plans. The tradeoff is that I have to maintain the schema and convert database rows into TypeScript objects myself. An ORM would become more useful as the data model grows.

## Data model

At UofM ITS, missing dates could hide aging tickets. The server sets `created_at` on every [ticket](server/schema.sql) and preserves it on reopening.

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

At 300 requests a day, the support team could accumulate 100,000 tickets in under a year. Of the three stretch goals, I chose pagination and sorting because they directly address how an agent would find and work through tickets as the inbox grows.

### How pagination works

The browser requests 10 tickets at a time for the demo. The API supports larger pages, with a maximum of 100 tickets per request. SQLite applies the filters and sorting before returning a page, so a search still covers the entire inbox.

I considered two approaches to loading the next page.

- **Offset pagination** asks the database to skip a number of results. After reading 60,000 tickets, it would ask SQLite to skip the first 60,000 and return the next page. This makes jumping to a specific page easy, but the work increases as the offset grows.
- **Cursor pagination** remembers where the previous page ended. The [cursor](server/pagination.ts) contains the last ticket's priority, creation time and ID. SQLite uses that position to find the next group of tickets. Including the ID ensures that tickets created in the same millisecond can still be ordered consistently.

Since agents generally work through a queue using Next and Previous, I chose cursor pagination. I added database indexes on `(priority, created_at, id)` and `(created_at, id)` to help SQLite retrieve tickets in the required order. If a priority changes, a ticket may move between pages, so saving refreshes the queue from the beginning.

### How I verified it at 100,000 tickets

The [benchmark script](server/benchmark.ts) uses the same database schema and pagination functions as the application. Running `npm run benchmark` generates 100,000 fictional tickets in a separate in-memory database. The dataset includes different priorities, statuses, tags and tickets with identical creation times. A fixed random seed makes the experiment repeatable.

I wanted to verify two things.

1. **Correctness.** The script retrieves every ticket across 2,000 pages of 50 tickets each and compares the results with a separate SQL query that sorts the entire dataset. **All 100,000 ticket IDs matched in order**, confirming that the traversal skipped or duplicated no tickets on the unchanged dataset.
2. **Performance.** Deciding to have ordered ticket IDs based on the created time of a ticket also had a big performance impact. I timed the same queries with and without the ordering indexes. In particular, I measured a page after the first 60,000 matching tickets to see whether performance held up deep into the queue.

| Query | Without ordering indexes | With ordering indexes |
| --- | ---: | ---: |
| First active page | 7.682 ms | 0.139 ms |
| Newest active tickets | 34.794 ms | 0.125 ms |
| Active page after 60,000 matches | 7.162 ms | 0.123 ms |
| Text search with no matches | 124.651 ms | 118.628 ms |

The indexed first and deep pages both took under 0.15 ms to retrieve. This shows that the pagination mechanism can continue efficiently across a large backlog. Text search remained slower because SQLite still had to inspect each candidate's text and tags.

## How I tested the inbox

**Automated tests.** `npm test` runs 23 [Vitest cases](server/tests/inbox.test.ts). I tested the classifier directly and sent requests through Fastify against fresh in-memory SQLite databases. One test adds an outage to a backlog of 300 High tickets. It must appear first, stay in Active while in progress, then leave Active and remain searchable under Resolved. Other cases cover the global urgent count, invalid writes, priority corrections and page boundaries.

**Browser checks.** In Chromium, I used Playwright to verify that a new outage updated the count without disturbing a filtered queue or unsaved draft. With 15 urgent tickets, the shortcut showed 10 on page one and 5 on page two. I also checked mobile navigation and recovery from a failed count request. These browser checks ran locally and are separate from `npm test`.

**Build and performance.** `npm run build` type-checks the app and builds the frontend. `npm run benchmark` generates a separate dataset, prints SQLite query plans and timings, and checks page order. It measures one reader, so it doesn't establish how many agents can work concurrently.

## With another day

At ITS, a ticket waiting on a customer looked just like one waiting on us. The distinction was buried in a note.

I'd add **Waiting for customer** with a required follow-up date. The ticket would return to Active when due and stay visible until someone followed up. I'd check that a Friday follow-up still appears on Monday even if nobody opened the inbox all weekend.

**Deadline-based triage.** I'd build on the approach we used at ITS and the [SLA-based views in Zendesk](https://support.zendesk.com/hc/en-us/articles/5604663490458-Using-SLA-policies). My proposed internal resolution targets would be:

| Priority | Resolution Target from creation |
| --- | ---: |
| Urgent | 4 hours |
| High | 12 hours |
| Medium | 24 hours |
| Low | 72 hours |

I'd confirm these targets with the support team. Urgent tickets would always come first, with the rest ordered by their earliest resolution deadline. A Low ticket that's been open for 74 hours would come ahead of a High ticket created an hour ago. This helps older requests receive attention during a backlog, and help keep the team on track with our ticket resolution target times.

If opting for a fixed policy, I discovered SQLite would allow me to calculate `deadline_at` as a virtual generated column using creation time and priority. I'd keep the clock running while a ticket is in progress/open, use visual indicators and colors to signal a ticket approaching its final hour and red for overdue tickets, and expose the deadline in a tooltip. I'd update the cursor and index for this ordering and rerun the 100,000-ticket benchmark. Tracking response times for an agent opening a ticket would need separate tracking of actual customer replies.

**Ownership and handoffs.** At UofM ITS we manually claimed tickets, and senior consultants sometimes took over sensitive cases. I'd add agent assignment and a database update that allows only one agent to claim an unassigned ticket. A version check on edits would also prevent agents from unknowingly overwriting each other's changes.

I'd start with the follow-up workflow in the extra day, then prototype deadline ordering. Ownership and conflict protection would be the next step as the shared inbox grows. If the additional fields and entities make database mappings harder to maintain, I'd evaluate Drizzle for typed queries and migrations.

## Time and AI use

I spent about **3½ hours** on design, implementation, testing and review.

**Implementation.** I made the product and architecture decisions after exploring alternatives with Codex using Matt Pocock’s `grill-me` approach. Codex revised, audited my code, and generated some of it, wrote tests, and ran benchmarks. 

**Frontend design.** I used Codex’s `design-taste-frontend` skill to review the [OmniLynx site](https://www.omnilynx.ai/) and its stylesheet. I adapted its Manrope headings, Inter body text and teal palette for a denser inbox, with 14px controls and 15px ticket subjects on desktop. [shadcn/ui’s combobox](https://ui.shadcn.com/docs/components/combobox) informed the [custom React tag picker](client/src/TagPicker.tsx).

**Review.** Two Codex agents checked requirements and code quality separately. One caught stale ticket details after a refresh. I used Superpowers and Playwright to verify the fix across two tabs while preserving unsaved edits.
