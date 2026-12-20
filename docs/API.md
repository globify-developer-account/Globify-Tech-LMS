# Globify Tech — API

Two entry points share the same service layer:

1. **Server Actions** (`src/server/actions/*`) — used by the web app. Input validated with Zod, authorized with `requirePermission`, audited.
2. **REST API** (`/api/v1/*`) — used by mobile apps and integrations. Same services, JSON envelopes, bearer tokens.

## Envelope

```json
{ "data": { }, "meta": { "nextCursor": "…" } }
{ "error": { "code": "FORBIDDEN", "message": "You do not have permission to publish courses." } }
```

Error codes: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `RATE_LIMITED`, `CONFLICT`, `INTERNAL`.

## Authentication

- Web: session cookie (Auth.js).
- Mobile: `POST /api/v1/auth/token` with email + password returns a session JWT; send as `Authorization: Bearer <token>`. Refresh via `POST /api/v1/auth/refresh`. Tokens are invalidated by bumping `sessionVersion` (sign-out everywhere).
- Mobile, Google/Facebook (`src/server/auth/app-sign-in.ts`): the app opens `GET /api/app-sign-in/start?provider=google&challenge=<base64url SHA-256 of its secret verifier>&ref=<referral?>` in a browser. That route ends any website session in the browser, keeps the challenge in a 10-minute cookie and hands over to Auth.js. `GET /api/app-sign-in/complete` then redirects to `globifytech://sign-in?code=…` (one use, 2 minutes, bound to the challenge) or `?error=…`; the sign-in page forwards failures there while the cookie is set. `/complete` issues at most 10 codes per person in 10 minutes, then returns `error=RateLimited`, and deletes that person's expired codes as it issues a new one. The app trades code + verifier at `POST /api/v1/auth/app-sign-in` for the same response as `/auth/token`. The OAuth clients keep the website's own callback.

## Pagination

Cursor-based: `?cursor=<id>&limit=20`. Responses include `meta.nextCursor`.

## Resources (v1)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/api/v1/me` | authenticated | profile, roles, permissions |
| GET | `/api/v1/courses` | public | published only; filters `category, level, mode, q`; cards from `src/server/api/course-card.ts`, with `poster` |
| GET | `/api/v1/courses/:slug` | public | full curriculum outline, preview lessons, `poster` |
| GET | `/api/v1/programs` | public | published programs with their courses' posters; only courses that are published and not deleted are listed |
| GET | `/api/v1/programs/:slug` | public | one program with its course cards in order; 404 when unpublished |
| GET | `/api/v1/about` | public | the CMS page `about` (HERO, TEXT, STATS, FEATURES, TIMELINE, INSTRUCTOR_GRID, FAQ, CTA sections in order), else `src/config/about.ts`; plus `contact` and `social` |
| GET | `/api/v1/auth/providers` | public | configured OAuth providers `[{ id, name }]` for "Continue with …" buttons |
| POST | `/api/v1/auth/app-sign-in` | public (10/min per IP) | `{ code, verifier }` from the mobile Google/Facebook flow (see Authentication) |
| GET | `/api/v1/offers/app-signup` | public (session optional) | the app sign-up offer, or `null` while none runs: `{ headline, details, endsOn, course, batch, claimed, yourBatch }` (see below) |
| GET | `/api/v1/student/dashboard` | `student.self` | cockpit payload |
| GET | `/api/v1/student/courses` | `student.self` | enrollments with progress |
| GET | `/api/v1/student/courses/:id/lessons/:lessonId` | enrolled | lesson content + signed video URL |
| POST | `/api/v1/student/lessons/:lessonId/progress` | enrolled | `{ positionSeconds, completed }` |
| POST | `/api/v1/student/quizzes/:quizId/attempts` | enrolled | start attempt |
| PUT | `/api/v1/student/quiz-attempts/:id` | owner | submit answers |
| POST | `/api/v1/student/assignments/:id/submissions` | enrolled | create submission |
| GET | `/api/v1/student/certificates` | owner | |
| GET | `/api/v1/student/notifications` | owner | |
| GET | `/api/v1/student/live-classes` | `student.self` | own batches' classes; `hasLink` instead of the meeting link; `recordings[]` |
| POST | `/api/v1/student/live-classes` | `student.self` | `{ liveClassId }`: marks present and returns the link, only from 15 min before the start until the end |
| POST | `/api/v1/ai/tutor` | enrolled | streaming chat, context = lesson |
| GET | `/api/v1/instructor/batches` | `batches.read` (own) | |
| POST | `/api/v1/instructor/attendance` | `attendance.mark` (own batch) | bulk mark |
| GET | `/api/v1/instructor/submissions` | `submissions.read` (own) | |
| POST | `/api/v1/instructor/submissions/:id/grade` | `submissions.grade` | rubric scores |
| POST | `/api/v1/leads` | public (rate-limited) | website lead capture |
| GET | `/api/v1/applications` | authenticated | own applications |
| POST | `/api/v1/applications` | public (rate-limited, 5/hour per user or IP) | submit application; attached to the account when signed in |
| GET | `/api/v1/verify/:code` | public | certificate verification |
| POST | `/api/v1/uploads/presign` | authenticated | returns presigned PUT URL |
| GET | `/api/v1/search?q=` | authenticated | scoped global search |
| GET | `/api/health` | public | liveness |

### App sign-up offer

Whoever creates their account in the mobile app while the offer runs gets one course free (`src/server/services/app-signup-offer.ts`).

- Set up in Admin → Settings → App sign-up offer: `offers.appSignupEnabled`, `offers.appSignupCourseSlug`, `offers.appSignupHeadline`, `offers.appSignupDetails`, `offers.appSignupEndsOn` (a Pakistan date, YYYY-MM-DD; a date that can't be read keeps the offer off). The page says whether it is running and why not.
- `POST /api/v1/auth/register` enrols every new student. `POST /api/v1/auth/app-sign-in` (Google/Facebook) does so only when the account is at most 30 minutes old. The website's own sign-up does not.
- The enrolment has no invoice, goes into the course's first OPEN or PLANNED batch with room (else no batch), happens once per student, pays no referral reward and is audited as `offer.app_signup`. A failure is logged and never fails the sign-up.
- `GET /api/v1/offers/app-signup`: `batch` is the one a new sign-up joins, with `seatsLeft`. With a session, `claimed` says the offer gave this student the course (read from the audit entry; someone who paid for the same course is not "claimed") and `yourBatch` is the batch they were put in.

## Webhooks (inbound)

| Path | Provider | Verification |
|---|---|---|
| `/api/webhooks/stripe` | Stripe | signature header |
| `/api/webhooks/paypal` | PayPal | transmission signature |
| `/api/webhooks/jazzcash` | JazzCash | secure hash |
| `/api/webhooks/easypaisa` | Easypaisa | hash |
| `/api/webhooks/whatsapp` | Meta Cloud API | `X-Hub-Signature-256` + verify token |
| `/api/webhooks/zoom` | Zoom | secret token |

All webhooks are idempotent via `WebhookEvent(provider, providerEventId)`.

## Versioning

Breaking changes create `/api/v2`. `v1` is supported for 12 months after `v2` ships.
