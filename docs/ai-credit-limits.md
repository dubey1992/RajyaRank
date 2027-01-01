# AI credit limits per person and batch

An Academic Head can stop one person or one batch from using up the institute's AI credits, without pausing everyone.

Behind the switch **AI credit limits per person and batch** (`ai_credit_person_limits`), off by default. It can be limited to chosen institutes. While it is off, limits already set don't apply.

## What a Head can set

On **AI Credits → Limits per person and batch**:

| Setting | For | What it does |
| --- | --- | --- |
| Monthly limit | One staff member | They can use this many credits a month |
| Monthly limit | One batch | Its students together can use this many credits a month. Staff questions about the batch don't count |
| Switch off | One staff member or student | They can't use the institute's credits until switched back on. Needs a reason |

The per-student daily limit stays as it was and applies as well.

- The page lists all staff, the 10 students who used the most this month, and every student who is switched off. For any other student, click their name in the **Activity log**.
- Months start on the 1st, Indian time. Empty means no limit.
- A failed question whose credit came back doesn't count.
- A student in two batches counts towards the one they joined first.
- Heads can be limited too. A Head can't switch themselves off.
- Questions asked at the same moment can't go past a limit: it stays locked while a credit is taken.

## What the person sees

**Staff** can't ask the AI assistant, and are told that the institute's limit is reached or that credits are off for them.

**Students** go on with their own plan. They get one in-app notice saying so: once a month for a batch limit, once each time they are switched off. When their own plan is used up too, the message says which institute limit was reached.

Messages are in the person's own language. The reason is shown only to Heads and in the audit log.

## Unusual use

Every 5 minutes the API looks for anyone who used **more than 3 times their own daily average** of the 14 days before, **and at least 30 credits**, that day. All active Heads get an email and an in-app notice. Each person is reported at most once a day. Demo and suspended institutes get none.

Someone with no use in the 14 days before is reported at 30 credits.

| Setting (API environment) | Default |
| --- | --- |
| `AI_UNUSUAL_USE_TIMES` | 3 |
| `AI_UNUSUAL_USE_MIN_CREDITS` | 30 |

Changing them needs an API restart, not a release.

## Endpoints (Academic Head only)

| Endpoint | |
| --- | --- |
| `GET /academic/ai-credits/limits` | Everyone and every batch on the page |
| `PUT /academic/ai-credits/limits/staff/:userId` | `{ monthlyLimit }`, a number or null |
| `PUT /academic/ai-credits/limits/batches/:batchId` | `{ monthlyLimit }`, a number or null |
| `POST /academic/ai-credits/limits/people/:userId/off` | `{ reason }` |
| `POST /academic/ai-credits/limits/people/:userId/on` | |

Each change is in the audit log: `ai_credits.staff_limit_set`, `batch_limit_set`, `person_switched_off`, `person_switched_on`.
