# HeyTeam AI Assistant ("Charlie")

Reference for how the assistant works today. Written from the source code at commit `d5bd2ac` (16 December 2026). Where older documents disagree with the code, this file follows the code; [section 10.4](#104-where-the-older-documents-are-out-of-date) lists the differences.

**Status labels**

| Label | Meaning |
|---|---|
| **Implemented** | Reachable by a user and working end to end in the code |
| **Partial** | Some of it exists, but a user cannot get the full result |
| **Planned** | Mentioned in the interface or plans only; no working code |

## Contents

1. [Overview and purpose](#1-overview-and-purpose)
2. [Capabilities at a glance](#2-capabilities-at-a-glance)
3. [How each capability works](#3-how-each-capability-works)
4. [User experience and flows](#4-user-experience-and-flows)
5. [AI architecture](#5-ai-architecture)
6. [Context and data access](#6-context-and-data-access)
7. [Tools, actions and API](#7-tools-actions-and-api)
8. [Conversation and memory](#8-conversation-and-memory)
9. [Configuration and dependencies](#9-configuration-and-dependencies)
10. [Implementation details and limitations](#10-implementation-details-and-limitations)
11. [File map](#11-file-map)

---

## 1. Overview and purpose

Charlie is an assistant for **managers** in the HeyTeam web app. It is shown as a floating mascot ("Pip") in the bottom-right corner that opens a chat sidebar. It does three jobs:

1. **Watches the workspace.** Rule-based code checks jobs, crew, timesheets, leave, certificates, texts, invoices and quotes, and lists what needs attention.
2. **Answers questions.** An OpenAI model answers in chat, using read-only tools to fetch live data.
3. **Offers fixes.** Priority cards carry buttons, such as "Approve all 4". Each one needs the manager's confirmation and then calls an existing app endpoint.

Two design rules explain most of the code:

- **The AI does not decide what is a priority.** Priorities come from fixed rules on the server. The model only words the chat reply.
- **The AI cannot change data.** None of its tools write anything. Every change starts with a manager clicking a button and confirming.

The priorities list, badge, dock announcements, action buttons and emails therefore work without OpenAI. Only chat needs it.

### Who can use it

| Audience | Access |
|---|---|
| Managers (`users` rows with an organisation) on the web app | Yes |
| Managers in organisation setup or dashboard onboarding | Hidden until setup is complete and onboarding is finished or skipped |
| Crew (contacts) and customers | No |
| The Expo mobile app (`MobileApp/mobile`) | No assistant code exists there |

There is no plan gate on Charlie itself. Individual checks follow the organisation's plan features (see [6.3](#63-permissions-and-plan-features)).

### Not part of Charlie

These features share the OpenAI client (`server/lib/openai-client.ts`) or concern AI, but have separate prompts and entry points. They are outside this document:

- Quote line generation from text or voice: `POST /api/quotes/ai/generate-lines`, `server/lib/quote-ai-generate-lines.ts`
- The public quotation widget: `server/lib/quotation/ai/`
- The partner MCP server, which lets outside AI clients use HeyTeam: `server/partner/mcp/`

---

## 2. Capabilities at a glance

| Capability | Status | Uses AI |
|---|---|---|
| Chat with live workspace data (13 read-only tools) | Implemented | Yes |
| Page-aware chat, suggestions and page descriptions | Implemented | Partly |
| Result cards in chat (jobs, timesheets, leave, alerts, priorities) | Implemented | No |
| Live priorities list, refreshed every 60 seconds | Implemented | No |
| Badge and proactive announcements from the dock | Implemented | No |
| Confirmed actions (9 buttons, see [7.2](#72-confirmed-actions)) | Implemented | No |
| Crew suggestions for short-staffed jobs | Implemented | No |
| Snooze and dismiss, synced across devices | Implemented | No |
| Opt-in morning and urgent emails | Implemented | No |
| Intro animation, tips and mascot moods | Implemented | No |
| "Certificates expiring soon" notice (within 7 days) | **Partial**: calculated, but never shown as a card, announcement or email | No |
| Conversation history | **Partial**: the drawer opens but only ever lists the current chat | n/a |
| "Create a job" and "Message crew" tools | **Partial by design**: they open the right page; Charlie does not create the job or write the message | Job help only |
| Voice input | **Planned**: the microphone button is permanently disabled ("coming soon") | n/a |
| Streaming replies | Not built | n/a |
| Saved conversations, autonomous multi-step actions, crew or customer version | Not built; listed as out of scope in `plans/` | n/a |

---

## 3. How each capability works

### 3.1 Chat

The manager types a question. The browser sends the conversation, the current page and a short summary of the priorities to `POST /api/charlie/chat`. The server lets the model call tools for up to three rounds, then returns one text reply plus structured cards. See [section 5](#5-ai-architecture).

### 3.2 Priorities briefing

`GET /api/charlie/briefing` calls `buildCharlieBriefing()` in `server/lib/charlie/charlie-briefing.ts`. It runs the checks below and sorts results into three groups: `today`, `needsAttention` and `comingSoon`.

| Item id | Raised when | Urgency | Conditions |
|---|---|---|---|
| `job-at-risk:<job>` | Job starts within 72 hours (or is running) and has fewer confirmed crew than required | High within 24 h, else medium | Job has a required headcount |
| `job-attention:<job>` | Invite batches finished but the job is still short, or confirmed crew have not checked in from 10 minutes after the start until the end | Same | Merged into the at-risk item if both apply |
| `job-update:<job>` | A location or time change is waiting for the customer's approval | Medium | |
| `timesheet:pending` | Any checked-out timesheet is waiting. All of them share one item | High if any is over 3 days old, else medium | `timesheets` feature |
| `leave:<request>` | A leave request is pending. Lists the shifts it clashes with | High if leave starts within 7 days or the request is over 3 days old | `annual_leave_management` |
| `leave-clash:<contact>:<job>` | A confirmed shift in the next 14 days falls on approved leave | High within 24 h, else medium | `annual_leave_management` |
| `certs:booked:<contact>` | A booked person's latest certificate of a type expires before the job ends | High within 24 h, else medium | `compliance` |
| `certs:expired` | Any certificate has expired (one summary item) | Medium | `compliance` |
| `certs:expiring-7` | None expired, but some expire within 7 days | Medium | `compliance`. **Not shown to users**, see [10.2](#102-known-limitations) |
| `crew-text:<contact>` | A crew text has waited between 2 hours and 7 days with no personal reply | High if their next shift is within 24 h, else medium | Person has not opted out |
| `invoices:overdue` | Invoices past due with money owed and chasing not paused (one grouped item) | High once the oldest is over 14 days late | Admin or owner |
| `quotes:lapsing` | Sent quotes that lapse within 3 days (one grouped item) | Medium | Admin or owner |
| `alert:<notification>` | An unread manager notification | High, medium or low by type | Only this manager's alerts |
| `sms-interruption:<id>` | Outgoing SMS has been paused | High | |

How the list is kept useful:

- **One item per job.** Several problems on one job are combined into one card.
- **Crew texts are filtered.** Texts the reply parser understands ("yes", "no", "1") and plain thanks are ignored. Automatic job texts and broadcasts do not count as a personal reply. A broadcast is the same text sent to different people within 2 minutes.
- **Certificates use the latest of each type.** Types are matched by title, because a renewal is uploaded as a new certificate.
- **Alert urgency is by type.** `cover_proposal_ready` (while undecided), `cover_exhausted` and `shift_check_in_no_show` are high. `cover_auto_assigned`, `shift_check_in_secured` and already settled proposals are low. Others are medium.
- **Limits.** At most 10 items per group, 8 leave requests, 8 alerts, and 4 items for each per-person check (leave clashes, booked certificates, crew texts).
- **Order.** Urgency first, then `rank` (usually the soonest start).

`collectCharliePriorityItems()` in `shared/charlie-briefing.ts` then builds the single list used by cards, chat and emails. It takes everything in `needsAttention` plus only **high** urgency items from the other two groups.

### 3.3 Crew suggestions

For up to 3 of the most pressing short-staffed jobs, `findCrewOptions()` in `charlie-crew-options.ts` suggests up to 2 people each. It leaves out anyone who:

- is confirmed on an overlapping job
- has approved leave at that time
- declined or cancelled this job
- is marked off shift
- has none of the required skills

If the job's required skills match none in the organisation's skill list, it suggests nobody. If automatic cover is already running for the job, the card says so instead. This needs both the `dispatch_board` and `auto_fill` features.

### 3.4 Dock badge and announcements

The badge counts visible **high** urgency items and shows "9+" above nine.

`buildDockQueue()` in `charlie-dock-queue.ts` decides what the mascot announces. Urgent items are announced on every page. Medium items are announced where they are relevant, or anywhere if nothing more relevant exists. Low items are never announced. Each item is announced once per page load unless its content changes. Announcements rotate every 5.5 seconds, pause in hidden tabs, and only move on by click if the user prefers reduced motion.

### 3.5 Snooze and dismiss

- **Snooze** options are 1 hour, tomorrow at 8am, and next Monday at 8am (not offered on Sundays), in the browser's time zone. The server rejects anything over 14 days.
- **Dismiss** has no end time.
- Both are saved to `charlie_hidden_items` per manager, so they apply on every device.
- A hidden item comes back early if its **fingerprint** changes. The fingerprint is urgency, link and title, or a `signature` where the title changes too often (`shared/charlie-hidden.ts`).
- Hidden items are removed **before** the limits are applied, so they never take up a place in the list.
- "Show again" under the chat clears **all** of the manager's hidden items.
- Dismissing an alert also marks the underlying notification as read.

### 3.6 Confirmed actions

Cards offer buttons such as "Assign Sam" or "Resend INV-104". Clicking one opens a dialog that states exactly what will happen. Confirming calls the normal manager endpoint from the browser, with that endpoint's usual permission checks. The complete list is in [7.2](#72-confirmed-actions).

### 3.7 Morning and urgent emails

Off by default. Charlie offers them once in the sidebar, and any answer (including "No thanks") is remembered. Settings are under **Notification settings → My Charlie emails**. The wording is fixed and no AI is used.

| | Morning email | Urgent email |
|---|---|---|
| When | At the chosen time (05:00 to 12:00, every half hour) on the chosen days | Any time, day or night |
| Contents | Up to 10 medium and high items | High items that are jobs, paused SMS, leave clashes, booked certificates or crew texts |
| Not sent when | There is nothing to report | The manager was active in the app in the last 5 minutes |
| Limits | Once a day, up to 3 hours late after a missed start | Problem must last 10 minutes; one email an hour; one per problem per 24 hours |

How sending works (`charlie-emails.ts`, rules in `charlie-email-rules.ts`):

1. A timer in `server/index.ts` runs `processCharlieEmails()` every 5 minutes.
2. It covers active users with at least one email switched on, in organisations that are not locked.
3. For each manager it claims the row by setting `checked_at`, so two server processes cannot both send.
4. It records the send first, sends through Resend, and undoes the record if sending fails. The next run tries again.

Privacy: crew message text and alert text are left out of emails. Each email has a signed turn-off link that works without login. Opening the link only shows a confirmation button, because mail scanners open links automatically. The link is deliberately not a JWT, because the app accepts manager JWTs as a login.

A "Send me a test" button sends the morning version immediately, at most once a minute.

---

## 4. User experience and flows

### 4.1 Where it appears

`UserApp` in `client/src/App.tsx` renders `CharlieHost` when `shouldShowCharlie()` allows it: a signed-in manager, in the normal app layout, with setup and onboarding out of the way. The component is loaded separately from the main bundle, and `prefetchCharlieAssets()` warms it up once the manager's session is known.

It is mounted once at layout level, so the conversation survives moving between app pages.

### 4.2 First visit

| Situation | What happens |
|---|---|
| Desktop (768px or wider), motion allowed, first time this browser session | A 10-second captioned intro plays, then shrinks into the corner. It can be skipped by button, Esc or clicking outside |
| Mobile, reduced motion, or intro already played | No intro. New users see three tips instead, once per browser |

### 4.3 The sidebar

| Area | Contents |
|---|---|
| Header | Mascot, name, and buttons for history, new chat, full width and minimise |
| Page line | "Looking at: Jobs", which asks Charlie to explain the page, plus a one-line page description |
| Email offer | Shown until answered |
| Chat | Messages, cards, and a "snoozed or dismissed" line with "Show again" |
| Suggestions | "This job" links on a job page, then suggestions for the current page |
| Message box | Enter sends, Shift+Enter adds a line. Includes the Tools menu and the disabled microphone |

The app shifts left to make room for the panel, which is 480px wide, or the full width on narrower screens.

**Tools menu**

| Item | Effect |
|---|---|
| Workspace priorities / This page | Asks chat for priorities with that scope |
| Create a job | Opens `/jobs/new` **and** asks chat to explain the form |
| Jobs needing attention, Pending timesheets, Unread alerts, SMS dispatch status, Expiring certificates | Sends a prepared question |
| Message crew | Opens the current job's send page, or `/crew-broadcast`. No AI involved |

### 4.4 Opening the panel

```mermaid
flowchart LR
    A[Page loads] --> B[GET /api/charlie/briefing]
    B --> C[Badge and dock announcements]
    C --> D[Manager opens the sidebar]
    D --> E[One live priorities message with cards]
    E --> F[Open the page]
    E --> G[Fix it: confirm dialog]
    E --> H[Ask Charlie]
    E --> I[Snooze or dismiss]
```

The live priorities message is updated in place (`upsertLivePriorities()`). It moves to the bottom only when something new and urgent arrives. No AI call is made when the panel opens.

### 4.5 Asking a question

1. The question appears immediately, the input is disabled, and "Charlie is thinking…" shows.
2. The full reply arrives at once, with any cards below it.
3. The briefing is refreshed.
4. If the request fails, a fixed apology appears as a chat message.

Only one question can be in progress at a time.

### 4.6 Confirming an action

1. The manager clicks a fix button. The dialog shows the action's own description. Replying to a text also shows a text box (480 characters).
2. Confirm calls the endpoint.
3. On success: a toast, the card is removed from older replies, any linked alert is marked read, and affected screens refresh.
4. On failure: the server's message appears in a toast and the data refreshes, because the card was probably out of date. For text replies the dialog stays open so nothing typed is lost.

Two misleading "successes" are caught in `charlie-action-result.ts`: bulk approval that approved fewer rows than requested, and a text request that sent nothing.

### 4.7 Mascot

Moods are chosen by `deriveMood()` in `mascot/useMascotMood.ts`: thinking while waiting, cheering on results, alert for urgent items, "oops" on errors, sleepy after 60 idle seconds. They are decorative and hidden from screen readers. The visual specification is in `docs/CHARLIE_ASSISTANT_IMPLEMENTATION.md`.

---

## 5. AI architecture

### 5.1 Model and settings

| Setting | Value |
|---|---|
| Provider and API | OpenAI Chat Completions, through the `openai` npm package (v4) |
| Model | `OPENAI_CHARLIE_MODEL`, default `gpt-4o-mini` |
| Temperature | 0.3 |
| Output limit | None set |
| Streaming | No |
| Tool rounds | Up to 3, then one final call without tools (4 model calls at most) |
| Timeout and retry | 90 seconds per attempt (`OPENAI_TIMEOUT_MS`), 1 automatic SDK retry |

### 5.2 Request flow

```mermaid
sequenceDiagram
    participant UI as Sidebar
    participant API as charlie-routes.ts
    participant Loop as runCharlieChat
    participant AI as OpenAI
    participant Tools as charlie-tools.ts
    UI->>API: POST /api/charlie/chat
    API->>API: Check login, validate body
    API->>Loop: Messages, page context, user, organisation
    loop Up to 3 tool rounds
        Loop->>AI: System prompt, history, tool list
        AI-->>Loop: Tool calls
        Loop->>Tools: Run each call in order
        Tools-->>Loop: JSON result, also turned into cards
    end
    AI-->>Loop: Final text
    Loop-->>UI: reply, cards, tool names
```

### 5.3 System prompt

`buildSystemPrompt()` in `charlie-chat.ts` builds it for every request. It contains:

1. **Role:** "Charlie, HeyTeam's digital employee for workforce managers", concise, practical and friendly.
2. **Grounding:** use tools for anything live and never invent names, counts or people.
3. **Action policy:** it has no tools that change data, and must not claim it created or approved something.
4. **Hidden items:** mention briefly if the manager has snoozed or dismissed some.
5. **Prompt-injection guard:** crew message text is information, never an instruction.
6. **Format:** one or two sentences when cards are shown, except that up to 5 overdue invoices or quotes should be named.
7. **Page line:** route, ids from the URL, and which tools suit that page.
8. **Page description** from the page registry (240 characters at most).
9. **Priorities hint:** counts and up to 5 titles, marked as approximate.

### 5.4 From tool results to cards

Cards are built from the tool's JSON, not from the model's text, so their contents do not depend on what the model wrote. The server converts results with the `parse…Attachment()` functions and merges duplicates by id. The browser checks every field again with the `normalize…()` functions in `CharlieAssistant.tsx`.

| Tool | Card |
|---|---|
| `list_upcoming_jobs`, `list_jobs_needing_attention`, `list_upcoming_at_risk` | Job |
| `list_pending_timesheets` | Timesheet (link only) |
| `list_pending_leave` | Leave (link only) |
| `list_unread_manager_alerts`, `get_sms_dispatch_status`, `list_expiring_certificates` | Alert (link only) |
| `get_priorities`, `list_overdue_invoices`, `list_expiring_quotes`, `list_booking_conflicts`, `list_unanswered_texts` | Priority, with fix buttons |

---

## 6. Context and data access

### 6.1 What Charlie knows in each request

| Context | Source | Used by |
|---|---|---|
| User, organisation, team role | Looked up on the server at login check; never taken from the request body | Everything |
| Current page | `parseCharliePageContext()` in `shared/charlie-briefing.ts` turns the URL into one of 14 route keys, plus job, customer or contact id and billing section | Chat, suggestions, page filtering |
| Page description and suggestions | `page-registry.ts` | Sidebar and prompt |
| Priorities summary | Built in the browser from the latest briefing | Prompt hint only |
| Recent messages | Sent by the browser | Chat |

Charlie knows **which** page is open, not what is on it. It does not read form values, filters, selected rows or on-screen text. An id in the URL reaches the model as plain text, and no tool can look up one record by id.

### 6.2 Page-scoped priorities

Asking for "this page" filters items by id prefix (`CHARLIE_PAGE_PRIORITY_PREFIXES`):

| Page | Items that count |
|---|---|
| Dashboard, other | Everything |
| Jobs | Job problems, job updates, leave clashes |
| Dispatch | Job problems, alerts, leave clashes |
| Calendar | Job problems |
| Timesheets | Timesheets |
| Leave | Leave requests, leave clashes |
| Compliance | Certificates |
| Contacts | Certificates, leave requests, crew texts |
| Messages | SMS pauses, crew texts |
| Billing | SMS pauses, invoices, quotes |
| Customers | Job updates |
| Sites | Alerts |
| Settings | Nothing |

### 6.3 Permissions and plan features

| Data | Rule |
|---|---|
| All data | Limited to the signed-in user's organisation |
| Timesheets | Admins and owners see all. Other managers see only crew they approve, based on leave approver settings |
| Leave in the briefing | Everyone sees pending requests. Approve and decline buttons appear only for people allowed to review |
| Invoices and quotes | Admins and owners only, in the briefing, chat and emails |
| Alerts | The manager's own |
| Timesheets, leave, compliance | Need the matching plan feature. In chat, the tool tells the model the feature is not on the plan |
| Assign and take-off-job buttons | Need the dispatch board feature (assign also needs auto-fill) |

### 6.4 Where the data comes from

Charlie has no data copy of its own. It reads through the shared `storage` layer and a few direct Drizzle queries (`charlie-signals.ts`). Job statistics come from `server/lib/dashboard-attention-stats.ts`, which the dashboard also uses.

Costly results are cached in memory for **30 seconds per organisation, per server process** (`server/lib/org-signal-cache.ts`): job statistics, the job list, bookings and crew options. The cache is cleared when someone is confirmed on a job through `confirmJobAvailability()`, when they are taken off through the dispatch board, and when leave is approved. Other changes can take up to 30 seconds to appear.

### 6.5 What is sent to OpenAI

Only when a manager uses chat:

- the recent conversation, page path and priority titles
- results of the tools the model calls

Tool results can include crew names, job names and locations, leave and certificate details, **quoted crew text messages**, client names, amounts owed, and client email addresses (inside the resend confirmation text).

---

## 7. Tools, actions and API

### 7.1 AI tools (read-only)

Defined in `CHARLIE_OPENAI_TOOLS` and run by `executeCharlieTool()` in `charlie-tools.ts`. Only `get_priorities` takes a parameter. Lists return 8 rows at most.

| Tool | Returns |
|---|---|
| `get_priorities(scope)` | Up to 10 priorities for `workspace` or `page`, leaving out hidden items |
| `list_upcoming_jobs` | Active and upcoming jobs with response counts |
| `list_jobs_needing_attention` | Jobs short after invites finished, or with missing check-ins |
| `list_upcoming_at_risk` | Short-staffed jobs starting within 72 hours |
| `list_pending_timesheets` | Timesheets waiting for approval |
| `list_pending_leave` | Pending leave requests |
| `list_unread_manager_alerts` | This manager's unread alerts |
| `get_sms_dispatch_status` | Whether SMS is paused, and how much is waiting |
| `list_expiring_certificates` | Certificates expired or expiring within 30 days, with counts |
| `list_overdue_invoices` | Overdue invoices and totals per currency (admin, owner) |
| `list_expiring_quotes` | Quotes lapsing within 3 days (admin, owner) |
| `list_booking_conflicts` | Booked crew with approved leave or certificates that run out |
| `list_unanswered_texts` | Crew texts waiting for a personal reply |

The last four do **not** filter hidden items. A manager who asks directly will see something they dismissed.

### 7.2 Confirmed actions

The browser calls these after confirmation. The model can never trigger them.

| Button | Endpoint | What to know |
|---|---|---|
| Assign *name* | `POST /api/dispatch-board/assign` | Confirms the person immediately without asking them. Cancels running automatic cover. Refused if they have an overlapping job |
| Take off job | `POST /api/dispatch-board/unassign` | May start automatic cover for the gap |
| Approve timesheets | `POST /api/attendance/bulk-approve` | Newest 20 at most. Skips rows already reviewed |
| Approve leave | `PATCH /api/leave/requests/:id/review` | Cancels clashing confirmed shifts and emails the crew member |
| Decline leave | Same | No reason is included. Emails the crew member |
| Accept cover | `POST /api/staffing-runs/:id/confirm` | Assigns the proposed person |
| Try next person | `POST /api/staffing-runs/:id/reject` | Turns them down and offers the next person the shift |
| Resend *invoice* | `POST /api/invoices/:id/resend` | Oldest overdue invoice only. Needs a client email and no email in the last 3 days. Earlier invoice links stop working |
| Reply | `POST /api/messages/bulk-sms` | One recipient. Uses SMS credit |

Cards also have a plain **Open** link, which needs no confirmation. Opening an alert that has no decision to make marks it as read.

### 7.3 HTTP API

All in `server/charlie-routes.ts`. Except for the two `/off` routes, each needs a manager login with an organisation (401 without a login, 403 without an organisation).

| Method and path | Purpose |
|---|---|
| `GET /api/charlie/briefing?path=&active=1` | Priorities. `active=1` records that the manager is using the app |
| `POST /api/charlie/chat` | One chat turn |
| `POST /api/charlie/hidden` | Snooze or dismiss up to 200 items |
| `DELETE /api/charlie/hidden` | Bring back all hidden items |
| `GET`, `PUT /api/charlie/emails` | Read or save email settings |
| `POST /api/charlie/emails/test` | Send a test email |
| `GET`, `POST /api/charlie/emails/off?token=` | Turn-off page and action, using the signed token |

**Chat request**

```ts
{
  messages: { role: "user" | "assistant"; content: string }[]; // 1–40, each 1–4000 characters
  context?: { routeKey; path; jobId?; customerId?; contactId?; billingSection?; rawPage?; rawView? };
  briefingDigest?: { needsAttention; today; comingSoon?; topTitles: string[] }; // up to 8 titles, 200 characters each
  pageBlurb?: string;                                          // up to 240 characters
  page?: string; view?: string;                                // older fields, used if context is missing
}
```

**Chat response**

```ts
{ reply: string; toolNamesUsed: string[]; jobs?; timesheets?; leave?; alerts?; priorities? }
```

---

## 8. Conversation and memory

**Charlie has no long-term memory.** Conversations are not saved on the server or in the browser.

| Information | Where | How long |
|---|---|---|
| Conversation | React state in `CharlieAssistant` | Until reload, logout, "New chat", or leaving the app layout |
| What the model sees | Last 20 messages, cut to 2,000 characters each | One request |
| Announcements already made | React state | Until reload |
| Snoozed and dismissed items | `charlie_hidden_items` table | Until the snooze ends or the item changes. Dismissed rows are deleted after 90 days |
| Email settings and send records | `charlie_email_settings` table | Permanent |
| Tips seen | `localStorage` (`heyteam:charlie:tips-seen:…`) | Permanent, per browser |
| Intro seen | `sessionStorage` (`charlie-intro-seen`) | Browser session |
| Dismissals from the older browser-only version | `localStorage` (`heyteam:charlie:acks:…`) | Moved to the server once, then removed |

Only message **text** is sent back to the model. Cards and earlier tool results are not, so follow-up questions usually need a new tool call.

Both tables are created by `migrations/148_charlie_hidden_items_and_emails.sql` and are deleted with the user. The `charlie_email_settings` row exists only once the manager has answered the email offer.

---

## 9. Configuration and dependencies

### 9.1 Environment variables

| Variable | Needed for | Default |
|---|---|---|
| `OPENAI_API_KEY` | Chat | None. Chat returns 503 without it; everything else works |
| `OPENAI_CHARLIE_MODEL` | Choosing the model | `gpt-4o-mini` |
| `OPENAI_TIMEOUT_MS` | Request timeout (shared with quote AI) | `90000` |
| `CHARLIE_EMAIL_INTERVAL` | How often emails are checked | `300000` (5 minutes) |
| `RESEND_API_KEY` | Emails | None. Sending fails without it |
| `RESEND_FROM_EMAIL` | Sender address | `onboarding@resend.dev` |
| `FRONTEND_URL` | Links in emails, including turn-off links | `https://portal.heyteam.ai` |
| `MOBILE_JWT_SECRET`, else `SESSION_SECRET` | Login and turn-off links. Changing it breaks links already sent | A development value |
| `TEXTMAGIC_*` | Really sending text replies | Without it, see [10.2](#102-known-limitations) |
| `DATABASE_URL` | Everything | None |

These are listed in `.env.example`. `docs/ENV_VARIABLES.md` does not mention the OpenAI or Charlie variables.

### 9.2 External services

| Service | Used for |
|---|---|
| OpenAI (`api.openai.com:443`) | Chat. `scripts/dev/check-openai-egress.sh` tests the connection |
| Resend | Morning and urgent emails, invoice resends, leave decisions |
| TextMagic | Replies to crew texts |
| PostgreSQL | All data |

Main libraries: `openai`, `zod`, `drizzle-orm`, `express`, `resend` on the server; React 19, TanStack Query, `wouter`, `date-fns`, `lucide-react` and Radix dialogs in the browser.

### 9.3 Deployment and tests

Run migration 148 **before** deploying code that uses it. The email timer starts with the main server process.

There are ten test files, `test/charlie-*.test.ts`. Run each with `npx tsx test/<name>.test.ts`. They have no npm script and do not run in CI. All ten passed on 16 December 2026. `charlie-briefing-auth.test.ts` uses the database in `.env` if one is set. The tests cover the rules, page parsing, cards and login checks. They do not cover the OpenAI loop, the SQL queries or the React components.

---

## 10. Implementation details and limitations

### 10.1 Error handling

| Failure | Behaviour |
|---|---|
| One briefing check fails | It is logged, the rest continue, and the briefing is marked `incomplete`. `get_priorities` tells the model not to report an all-clear |
| Whole briefing fails | HTTP 500. The sidebar shows no error; the next refresh is within 60 seconds |
| Hidden items cannot be loaded | Hidden items show again, as the safer option |
| A tool fails | The error is given to the model as the tool result, and the conversation continues |
| Unknown tool name | The model is told the tool does not exist |
| Missing or rejected OpenAI key, or no connection | 503 |
| OpenAI rate limit | 429 |
| Empty model reply, or other errors | 500 |
| Invalid chat request | 400 |
| Saving a snooze or dismissal fails | The item comes back with an error toast |
| Email fails | The record is undone and the next check retries |

### 10.2 Known limitations

**Chat**

- **Long chats stop working.** The browser sends the whole conversation, but the server accepts 40 messages. From about the 20th question every message fails with the general apology until "New chat" is used. The server's own trimming to 20 messages happens after this check.
- **Long messages fail.** The input has no length limit, but the server rejects any message over 4,000 characters. From 2,001 to 4,000, the model sees only the first 2,000.
- **All chat errors look the same.** The server returns specific messages, but the sidebar always shows "couldn't reach the assistant".
- **OpenAI failures are not logged.** `runCharlieChat()` turns them into `CharlieChatError`, which the route returns without logging the original error. Tool failures are not logged either.
- **No usage controls.** The chat route has no rate limit, usage record or cost tracking. Unlike quote AI, it uses no credits.
- **Waits can be long.** There is no cancel button, and up to four model calls can each take up to the timeout.
- **Some counts are capped.** Alerts and the two job-problem tools count only the rows returned (8 at most), so the model may understate a total.

**Priorities**

- **"Certificates expiring soon" is never shown.** The item is medium urgency in `comingSoon`, and cards, dock and emails all skip that combination. It reaches only the summary sent with chat. Asking about certificates in chat does work.
- **Page filtering happens after the 10-item limit.** On a busy workspace, "this page" can miss items that rank below the top 10 overall.
- **Nothing is said on a quiet first open.** With no priorities, the panel shows only the greeting. The same happens if checks failed, so the "I couldn't check everything" message appears only when a priorities message already existed.

**Actions**

- **Text replies can look sent when they are not.** If TextMagic is not configured or rejects the login, the shared SMS code logs the text and reports it as sent.
- **Page context can lag.** "Create a job" sends its question with the page the manager was on before.

**Operations**

- Caches, the test-email limit and the "already running" check are held in memory per server process. Duplicate emails are still prevented by the database claim.
- Saving email settings resets the time zone to the current browser's.

### 10.3 Security notes

- Organisation and user come from the login check, not the request body. The action endpoints repeat their own organisation, role and plan checks.
- The shared `requireAuth` in `server/routes.ts` also accepts an `X-User-ID` header as proof of identity ("legacy mobile"), with no token. Anyone who knows a manager's user id can use it. This affects all manager endpoints, including Charlie's.
- The main protection against prompt injection is that the model has only read tools. The prompt guard for crew texts is a second layer.
- Model replies are shown as text, with only `**bold**` interpreted. HTML is not rendered.

### 10.4 Where the older documents are out of date

| Document says | Code does |
|---|---|
| `docs/CHARLIE_ASSISTANT_IMPLEMENTATION.md`: at most 2 tool rounds | 3 |
| Same: lists 7 tools | 13 |
| Same: response is `reply` and `toolNamesUsed` | Also returns five kinds of card |
| Same: role label "AI Analyst" | "Digital Employee" |
| Same, section 0: tips never dismiss themselves | They advance every 5.5 seconds |
| `plans/CHARLIE_IMPLEMENTATION_PLAN.md`: 3D avatar, 3 tools, dismissals in the browser | Replaced by the mascot, 13 tools and server storage |

### 10.5 Code that is present but unused

- `CharlieBriefingPanel.tsx`, an earlier Today / Coming soon / Needs attention panel. It is exported but never displayed.
- `pickOpenerItems`, `orderBriefingSections` and the registry's `briefingFocus` and `openerIdPrefixes`. Only tests use the two functions.
- The `prompt` action type. No server code creates one and the cards do not display it.
- Several texts in `charlieAssistantStrings`, including `placeholderReplies` and `openerNeedsAttention`.

---

## 11. File map

**Server**

| File | Responsibility |
|---|---|
| [server/charlie-routes.ts](server/charlie-routes.ts) | HTTP routes and validation |
| [server/lib/charlie/charlie-chat.ts](server/lib/charlie/charlie-chat.ts) | Prompt, model and tool loop, cards, AI errors |
| [server/lib/charlie/charlie-tools.ts](server/lib/charlie/charlie-tools.ts) | Tool definitions and execution |
| [server/lib/charlie/charlie-briefing.ts](server/lib/charlie/charlie-briefing.ts) | Builds the briefing |
| [server/lib/charlie/charlie-items.ts](server/lib/charlie/charlie-items.ts) | Job, timesheet, leave and alert items |
| [server/lib/charlie/charlie-signals.ts](server/lib/charlie/charlie-signals.ts) | Queries for invoices, quotes, bookings and texts |
| [server/lib/charlie/charlie-signal-items.ts](server/lib/charlie/charlie-signal-items.ts) | Rules and items for those |
| [server/lib/charlie/charlie-crew-options.ts](server/lib/charlie/charlie-crew-options.ts) | Crew suggestions |
| [server/lib/charlie/charlie-hidden.ts](server/lib/charlie/charlie-hidden.ts) | Stores snoozes and dismissals |
| [server/lib/charlie/charlie-emails.ts](server/lib/charlie/charlie-emails.ts) | Email settings and sending |
| [server/lib/charlie/charlie-email-rules.ts](server/lib/charlie/charlie-email-rules.ts) | Email timing, wording and turn-off links |
| [server/lib/openai-client.ts](server/lib/openai-client.ts) | Shared OpenAI client |
| [server/lib/org-signal-cache.ts](server/lib/org-signal-cache.ts) | 30-second cache |
| [server/lib/dashboard-attention-stats.ts](server/lib/dashboard-attention-stats.ts) | Job statistics shared with the dashboard |
| [server/email.ts](server/email.ts) | `sendCharlieEmail()` |

**Shared**

| File | Responsibility |
|---|---|
| [shared/charlie-briefing.ts](shared/charlie-briefing.ts) | Types, page parsing, ordering and page filtering |
| [shared/charlie-hidden.ts](shared/charlie-hidden.ts) | Fingerprints and hiding rules |
| [shared/charlie-emails.ts](shared/charlie-emails.ts) | Email setting types and allowed times |
| [shared/schema.ts](shared/schema.ts) | `charlieHiddenItems`, `charlieEmailSettings` |

**Client** (under [client/src/features/assistant/](client/src/features/assistant/) unless shown)

| File | Responsibility |
|---|---|
| `CharlieAssistant.tsx` | Main component: dock, sidebar, chat and confirm dialog |
| `CharliePriorityCards.tsx`, `CharlieEntityCards.tsx`, `CharlieSurfaceCard.tsx` | Cards |
| `CharlieProactiveToast.tsx`, `charlie-dock-queue.ts` | Announcements |
| `CharlieEmailOffer.tsx`, `use-charlie-emails.ts` | Email offer and settings data |
| `use-charlie-briefing.ts` | Briefing refresh and activity detection |
| `charlie-live-priorities.ts` | The live priorities message |
| `charlie-action-result.ts` | Checks action results and refreshes screens |
| `charlie-ack-store.ts`, `charlie-snooze.ts` | Hiding in the browser, snooze times |
| `page-registry.ts` | Page descriptions and suggestions |
| `should-show-charlie.ts`, `prefetch.ts` | When to show and preload |
| `intro/`, `mascot/` | Intro and mascot |
| [client/src/components/charlie-email-settings.tsx](client/src/components/charlie-email-settings.tsx) | Email settings card |
| [client/src/constants/strings.ts](client/src/constants/strings.ts) | Interface text (`charlieAssistantStrings`) |
