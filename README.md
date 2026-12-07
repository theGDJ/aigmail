# AI Mail Summarizer

A full-stack, production-shaped email management application that reads your inbox and answers the
questions that matter: **what is this email about, what do I need to do, by when, how important is it,
and do I need to reply?**

Built as an applied-research system (React + Express + MongoDB + Prisma + Google OAuth/Gmail API +
OpenAI / Groq) that also runs **completely offline** with a deterministic analysis engine and a seeded mailbox,
so every feature is demonstrable without any external credentials.

---

## 1. Feature map

| Spec area | Where it lives | Status |
| --- | --- | --- |
| Authentication (Google OAuth 2.0, sessions, logout) | `server/src/services/authService.js`, `server/src/routes/authRoutes.js` | ✅ + password-free demo login |
| Gmail integration (sync, metadata, body, labels, read state) | `server/src/services/providers/gmailProvider.js`, `server/src/services/emailService.js` | ✅ |
| AI summarization (short / medium / detailed) | `server/src/services/ai/aiService.js` | ✅ |
| Key point extraction | `localAnalyzer.js` / OpenAI prompt | ✅ |
| Action item extraction (with completion state) | `ActionItem` model + `/api/tasks` | ✅ |
| Deadline detection (explicit, meeting, appointment, general) | `localAnalyzer.parseDateMention`, `Deadline` model | ✅ |
| Priority (Urgent/High/Medium/Low) with reasons | `classifyPriority` | ✅ |
| Categories (Work … Other, extensible) | `classifyCategory` + `CATEGORIES` | ✅ |
| Importance score 0–100 with reasons | `calculateImportance` | ✅ |
| AI reply generator (5 tones, editable, never auto-sent) | `ReplyComposer.jsx`, `generateReply` | ✅ |
| Translation (EN/HI/TA/ES/FR/DE, cached) | `Translation` model, `translateEmail` | ✅ |
| Analytics dashboard (volume, categories, priority, senders) | `analyticsService.js`, `Analytics.jsx` | ✅ |
| Daily AI digest (enable/disable + time) | `digestService.js`, `DigestCard.jsx` | ✅ |
| Important email notifications (threshold configurable) | `notificationService.js`, bell menu | ✅ |
| Spam/phishing warnings (decision support only) | `detectPhishing`, security panel | ✅ |
| Voice summaries | `useSpeech` (Web Speech API) | ✅ |
| Personal AI preferences | `preferenceService.js`, `Settings.jsx` | ✅ |
| Multi-account architecture (provider interface) | `services/providers/index.js` | ✅ Gmail + Mock, Outlook slot prepared |

---

## 2. Architecture

```
┌──────────────────────────── React (Vite + Tailwind) ─────────────────────────────┐
│ Login · Dashboard · Inbox (master/detail) · Email detail · Tasks · Analytics ·   │
│ Settings        AuthContext + ToastContext · axios (cookies + CSRF) · recharts    │
└───────────────────────────────────┬──────────────────────────────────────────────┘
                                    │ REST /api (session cookie + X-CSRF-Token)
┌───────────────────────────────────▼──────────────────────────────────────────────┐
│ Express API                                                                      │
│  middleware: helmet · cors · rate limit · CSRF · zod validation · error handler   │
│  routes: auth · emails · ai · tasks · analytics · preferences · digest · notifs   │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Services  (no route handler touches the DB, a provider or a prompt directly)      │
│  emailService · aiService · analyticsService · taskService · digestService        │
│  notificationService · preferenceService · authService                            │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Email provider interface            │  AI layer                                   │
│  Gmail provider (googleapis)        │   prompts.js   (centralized, versioned)     │
│  Mock provider (seeded mailbox)     │   openaiClient.js (timeout, retry, JSON)    │
│  Outlook provider (registered)      │   localAnalyzer.js (deterministic engine)   │
│                                     │   schema.js (zod validation of AI output)   │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Email pipeline: raw → decode → MIME walk → HTML→text → strip quotes/signature →   │
│                 normalize whitespace → clean body → AI                            │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Prisma → MongoDB (User, EmailAccount, Email, Summary, ActionItem, Deadline,       │
│                      Translation, Preference, Digest, Notification)              │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### Two engines, one contract

`aiService` exposes the same functions regardless of configuration, and **every** response is validated
against a zod schema before it can be stored:

- **AI mode** (`OPENAI_API_KEY` or `GROQ_API_KEY` set): one structured JSON request per email, one automatic repair
  attempt if the JSON or the shape is invalid, then a safe fallback.
- **Local mode** (default, no key): a rule-based engine in `localAnalyzer.js` — deterministic (same input →
  same output), no network, no cost, suitable for reproducible offline experiments.

Design rules enforced by the local engine (and asked for from the model in `prompts.js`):
never invent dates, never invent action items, distinguish facts from interpretation, keep priority
consistent with the stated reasons.

---

## 3. Quick start

Prerequisites: Node ≥ 20, MongoDB (local instance or MongoDB Atlas).

```bash
# 1. install (npm workspaces: client + server)
npm install

# 2. configure the backend
cp server/.env.example server/.env
#   → set DATABASE_URL (e.g. mongodb://localhost:27017/ai_mail_summarizer)
#   → set a fresh SESSION_SECRET:
#     node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

# 3. push schema & indexes to MongoDB + demo data (24 realistic emails, analyzed, with tasks/deadlines/digest)
npm run db:push
npm run db:seed

# 4. start both apps (Express :4000, Vite :5173)
npm run dev
```

Open <http://localhost:5173/login> and pick **Continue with demo mailbox**.

> Cookies are host-scoped, so the Vite dev server proxies `/api`, `/auth` and `/health` to Express on
> port 4000. That keeps the session first-party and makes the OAuth redirect chain behave exactly as it
> does in production behind one origin.

### Switching to real Google + OpenAI

1. Google Cloud Console → *Credentials* → OAuth client (Web application) with the redirect URI
   `http://localhost:4000/auth/google/callback`; enable the **Gmail API**.
2. Put `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `server/.env`.
3. Put `OPENAI_API_KEY` in `server/.env` to swap the local engine for the model.
4. Restart the server and use **Continue with Google** (the app requests `gmail.readonly`,
   `gmail.modify`, `gmail.send` and stores refresh tokens for offline sync).

Nothing else changes: the same routes, the same schema, the same UI.

---

## 4. REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/auth/google` → `/auth/google/callback` | OAuth 2.0 (browser redirect flow) |
| POST | `/api/auth/demo` | Password-free demo session |
| GET | `/api/auth/me` | Session user, preferences, accounts, capabilities |
| POST | `/api/auth/logout` | Clear session |
| GET | `/api/emails` | List with search, filters, sorting, pagination |
| GET | `/api/emails/:id` | Full email + AI analysis |
| POST | `/api/emails/sync` | Provider sync (+ analyze the newest N) |
| POST | `/api/emails/analyze-pending` · `/api/emails/reanalyze` | Analyze the backlog / re-run with new settings |
| PATCH | `/api/emails/:id/read` · `/api/emails/bulk/read` | Read state (propagates to the provider) |
| POST | `/api/emails/:id/reply` | Send a user-confirmed reply |
| POST | `/api/ai/analyze/:emailId` | Full structured analysis (summary, points, tasks, deadlines, priority, category, score, risk) |
| POST | `/api/ai/summarize|key-points|action-items|deadlines|classify|category|importance|phishing/:emailId` | Individual capabilities |
| POST | `/api/ai/reply/:emailId` | Draft reply (tones) — never auto-sent |
| POST | `/api/ai/translate/:emailId` | Translate body and/or summary |
| GET | `/api/tasks` · PATCH `/api/tasks/:id` | Action items + completion |
| GET | `/api/analytics` | Dashboard aggregates |
| GET/PUT | `/api/preferences` | AI preferences |
| GET | `/api/digest` | Daily AI digest (cached per day) |
| GET | `/api/notifications` · PATCH `/api/notifications/:id` | Important-email alerts |
| GET | `/health` | Liveness + database probe |

---

## 5. Security

- Google OAuth 2.0 only — passwords are never collected or stored.
- Session is a signed JWT in an **httpOnly** cookie; a separate readable `ams_csrf` cookie is echoed in
  `X-CSRF-Token` for every mutation (double-submit pattern).
- OAuth `state` is verified against an httpOnly cookie to block CSRF on the callback.
- `helmet`, strict CORS (single configured origin, credentials), rate limits (API 300/min, auth 60/15min,
  AI 30/min), body size limits.
- Every request body/query/param is validated with zod; AI output is validated against a schema.
- Prisma parameterises all SQL (no string-built queries); React escapes all rendered content.
- Tokens, `GOOGLE_CLIENT_SECRET`, `OPENAI_API_KEY` and refresh tokens never leave the server and are
  never included in API responses (`listAccounts` selects explicit fields only).
- The logger redacts any key matching `token|secret|key|authorization|password|cookie`.

---

## 6. Testing

```bash
npm test                     # 55 unit tests (pipeline, engine, AI contract, quality guardrails)
npm --workspace server run test:watch
```

The suite includes *quality guardrails* that pin the behaviour that makes the analysis trustworthy:
no phantom deadlines, no greetings-as-tasks, no tasks from marketing mail, calibrated `urgent`,
security warnings that do not cry wolf, and exactly one risky email in the seeded mailbox.

Manual end-to-end paths worth exercising after changes:
1. Login → dashboard → sync → inbox → open an email (analysis appears, read state flips).
2. Generate a reply, edit it, confirm → demo mode records it locally / Gmail sends it.
3. Translate a summary, play it back with the voice button.
4. Toggle preferences → re-analyze → confirm the summaries change depth/language.
5. Complete tasks and watch the dashboard/analytics counters move.

---

## 7. Project structure

```
.
├── client/                     React + Vite + Tailwind
│   └── src/{components,context,hooks,pages,services,utils}
├── server/                     Express + Prisma
│   ├── prisma/{schema.prisma,seed.js,migrations}
│   ├── src/{config,controllers,lib,middleware,routes,services}
│   │   └── services/{ai,providers}
│   └── tests/
├── .env.example → server/.env.example
└── package.json                npm workspaces + helper scripts
```

---

## 8. Research / evaluation notes (IEEE track)

The system is positioned as an *applied* system that wraps LLM summarization, not as a new model. Because
the local engine is deterministic and offline, the full experimental harness can run reproducibly:

- **Automatic metrics** — ROUGE-1/2/L and BERTScore against reference summaries held in a labelled set.
  With `localAnalyzer` the score for a given input is identical on every machine; with OpenAI mode set
  `temperature` (already 0.1 for analysis, 0 for translation) and record `modelUsed`, `engine` and
  `promptVersion` (stored on every `Summary` row) so runs are traceable.
- **Task-level accuracy** — action-item and deadline extraction against a hand-labelled subset; the
  `Deadline.dateText` field preserves the literal wording, which makes scoring against annotations direct.
- **Classification accuracy** — priority and category accuracy/F1 per class.
- **Hallucination rate** — fraction of extracted dates/tasks not present in the source email.
- **Human evaluation** — accuracy, relevance, conciseness, readability, completeness, usefulness
  (5-point Likert) on a sample stratified by category.

Report only measured values: no results are pre-populated anywhere in this repository.

---

## 9. Roadmap

- Outlook/Microsoft Graph provider (the interface and the `OUTLOOK` enum already exist).
- Scheduled workers for sync + digest (currently an in-process 15-minute scheduler) via a queue.
- Thread-level summarization (EmailSum-style) using `Email.threadId`, which is already captured.
- Retrieval-augmented reply drafting from the user's own sent mail.
- Vector search over summaries for "ask your inbox" style queries.

## Outlook task-pane add-in (preview)

The project includes a sideloadable Outlook read-mode task pane for analyzing the selected message and opening a reviewed reply. See [outlook/README.md](outlook/README.md) for deployment, privacy, sign-in limitations, and manifest generation. This is separate from the unimplemented Outlook mailbox sync provider.

### VIP contacts and pinned inbox messages

After updating, run `npm run db:push` to generate the Prisma client and create the new MongoDB indexes (a MongoDB replica set is required). In Settings → VIP Contacts add up to five addresses; the email detail view also offers **Add sender to VIPs**. New inbox messages received after a contact was added are pinned separately, while earlier messages are not. Pins persist until the message is opened and explicitly unpinned. Removing a VIP leaves existing pins alone. Any inbox message can also be pinned manually from its detail view.

The pinned section remains above the regular list regardless of filters; pinned messages are excluded from the regular inbox pagination. While the inbox is visible, it requests a sync every minute without re-running AI analysis, and displays sync failures. External Gmail archive/deletion is reconciled during sync; transient provider errors do not remove pins. Sync currently examines the provider's limited recent-message window, not an exhaustive incremental history: messages outside that window can be missed until fetched, and changes made outside the app are not reflected while it is closed. Local cache deletion removes the pin and suppresses automatic re-pinning of that same message on a later sync.

## Mail Assistant: local model setup (step 1)

Mail Assistant provides a floating chat widget backed by opt-in local indexing, retrieval, and a streaming chat API. It is separate from the existing summarization feature, which can still use OpenAI or Groq if configured. To avoid external AI processing by those existing features as well, leave `OPENAI_API_KEY` and `GROQ_API_KEY` unset.

1. Install Ollama from its official distribution for your OS. Run the backend and Ollama on the **same machine**. The assistant connects only to `127.0.0.1` and does not accept a remote host or follow redirects.
2. Copy `server/.env.example` to `server/.env` if needed. Defaults are `llama3.2:3b` for generation and `nomic-embed-text` for embeddings; change `ASSISTANT_GENERATION_MODEL` and `ASSISTANT_EMBEDDING_MODEL` to other locally installed Ollama models if desired. Chunk size, overlap, top-k, SQLite index path, timeout, and loopback port are also configured there. Switching embedding models will require a full reindex once indexing is implemented.
3. Stop any existing Ollama service on the configured port. In a separate terminal, run:

   ```bash
   npm --workspace server run assistant:serve
   ```

   This starts Ollama on loopback with `OLLAMA_NO_CLOUD=1`. For a service managed by your OS, configure that environment variable on the **server process** instead and restrict its network access. Merely setting it on the app or pull command does not change an already running server.
4. In another terminal, download the configured model weights and test them:

   ```bash
   npm --workspace server run assistant:pull
   npm --workspace server run assistant:smoke
   ```

   Downloading weights requires internet and disk space; model inference and embedding are local afterward. The smoke test uses only synthetic text and reports vector dimensions and generation success. A missing model or stopped Ollama should produce an actionable error. You can also run `npm --workspace server exec -- vitest run tests/assistantOllama.test.js` without downloading models.

The assistant client rejects cloud model names and checks Ollama model metadata for remote aliases before submitting text. These checks are not a substitute for a trusted local Ollama server: disable its cloud features and, for a strict no-egress guarantee, use OS/container network policy to block outbound traffic for the Ollama process after model download. The SQLite index holds sensitive email-derived data; protect and back it up accordingly.

### Mail Assistant: indexing (step 2)

Indexing is **off until explicitly started**. It only processes the signed-in user's cached emails, with chunks and metadata stored in the local SQLite file configured by `ASSISTANT_VECTOR_PATH`. sqlite-vec stores float32 embeddings and will provide local similarity functions; this initial implementation uses SQLite rows with a per-user index, not an approximate-nearest-neighbor vector index. Chunk sizes are approximate, not exact model-token counts. New or changed cached emails are queued after sync; a read-state change also queues an update. Removing a cached email removes its indexed data. The worker resumes enabled users after a server restart and uses a single in-process queue; run only one backend instance against an index file. Changes in Gmail are only picked up when this app syncs them.

**Verify indexing:** Start the app and the local Ollama server as above, sign in to the app, and sync or seed test emails. You can use the widget or verify the API directly in the browser developer console **on the app origin**:

```js
// Start indexing for your signed-in account (requires the existing CSRF cookie).
const csrf = decodeURIComponent(document.cookie.match(/(?:^|; )ams_csrf=([^;]+)/)?.[1] || '');
await fetch('/api/assistant/reindex', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } }).then(r => r.json());
// Repeat to inspect progress: queued, indexing, ready, or error.
await fetch('/api/assistant/index-status', { credentials: 'same-origin' }).then(r => r.json());
// Disable and remove this user's index (requires the same CSRF token).
await fetch('/api/assistant/disable', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } }).then(r => r.json());
```

`processed` and `total` count emails, not chunks; new messages arriving during a scan can trigger another pass. An Ollama error is reported in status and can be retried by calling reindex. Reindexing after a model or chunking configuration change regenerates affected vectors. The index and embeddings are sensitive and stored unencrypted on the server. The default directory is ignored by Git, the file is created with owner-only permissions, and SQLite secure deletion is enabled, but filesystem snapshots/backups and custom paths must be protected separately. Disabling removes this user's rows, not external backups. Native SQLite dependencies may require a C++ build toolchain on systems without matching prebuilt binaries.

Run focused automated tests with `npm --workspace server exec -- vitest run tests/assistantIndex.test.js tests/assistantJob.test.js tests/assistantOllama.test.js`. They use synthetic messages and a mocked embedding model; a real end-to-end test additionally requires MongoDB and Ollama. The widget is available from the bottom-right of the signed-in app.

### Mail Assistant: retrieval (step 3)

`POST /api/assistant/search` is an authenticated, CSRF-protected **temporary verification endpoint**. It returns structured retrieval results, not an AI answer. It uses local embeddings and sqlite-vec cosine distance with a small literal-keyword boost for content questions. Both candidate selection in SQLite and source validation in MongoDB are scoped to the signed-in user; stale and deleted chunks are excluded. The assistant must be enabled. Content search requires a ready index; counts and supported metadata lists query the user's cached mail in MongoDB without embeddings.

After setting up and indexing test messages as above, verify from the app's browser console:

```js
const csrf = decodeURIComponent(document.cookie.match(/(?:^|; )ams_csrf=([^;]+)/)?.[1] || '');
const search = message => fetch('/api/assistant/search', {
  method: 'POST', credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
  body: JSON.stringify({ message })
}).then(r => r.json());
await search('How many emails from Priya last week?');
await search('Summarize today’s unread emails');
await search('Do I have any emails about invoices?');
await search('What is the difference between IMAP and POP3?');
```

Results can contain email text; use synthetic messages and avoid sharing or capturing console output for sensitive mail. Check that counts and filters match the current user's cached mailbox and that `citations` contain only that user's messages. The retrieval test endpoint returns `kind: general` with no email lookup; use the chat endpoint to generate an answer. A `notFound` result reports "I couldn't find that in your emails." Run `npm --workspace server exec -- vitest run tests/assistantRetrieval.test.js tests/assistantRetrievalRoutes.test.js` for automated isolation, routing, stale-data, and not-found tests.

Current limitations: date filters use UTC calendar boundaries, not the user's configured timezone; supported relative dates are today, yesterday, this week, last week and last seven days. Labels must match stored label IDs, and sender matching uses the stored sender address/display name—not a contact directory. Ambiguous relationships such as "my boss" need a name or address. Topic counts use literal substring matching, not semantic equivalence; supported counts cover only cached mail. List responses are capped and include a `partial` flag. The simple rule classifier and similarity threshold can miss relevant mail or misclassify a question; unsupported filters should be clarified rather than treated as exact. The next section describes the streaming generation API and its limitations.

### Mail Assistant: streaming chat API (step 4)

`POST /api/assistant/chat` accepts `{ "message": "...", "history": [] }` under the existing session and CSRF protection. `history` is optional and limited to the last 12 `{ role: "user" | "assistant", content: "..." }` messages. The server does **not** persist chat history; clients must manage and clear their own in-memory copy. `DELETE /api/assistant/history` cancels that user's active streams and confirms no server history is stored. Disabling or reindexing also cancels active streams.

The response is newline-delimited JSON: `sources` carries citations (email ID, subject, sender, date), `delta` contains answer text, `done` marks completion, and `error` reports a safe failure. Events can be split across network chunks. Counts are returned deterministically from the database, not generated by the model; the count covers the cached mailbox and the cited messages may be only a sample. Empty email results return "I couldn't find that in your emails" without invoking generation. General questions do not retrieve email. The existing retrieval parser's date and matching limitations still apply.

To verify with synthetic mail after signing in and indexing, use this browser-console example on the app origin (the output can contain sensitive data):

```js
{
  const csrf = decodeURIComponent(document.cookie.match(/(?:^|; )ams_csrf=([^;]+)/)?.[1] || '');
  const controller = new AbortController();
  window.stopMailAssistant = () => controller.abort(); // Call this to stop generation.
  const response = await fetch('/api/assistant/chat', {
    method: 'POST', credentials: 'same-origin', signal: controller.signal,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ message: 'What is the difference between IMAP and POP3?', history: [] })
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split('\n'); buffer = lines.pop();
    lines.filter(Boolean).forEach(line => console.log(JSON.parse(line)));
    if (done) { if (buffer.trim()) console.log(JSON.parse(buffer)); break; }
  }
}
```

Try a question about a known test email and check the `sources` event, then an unrelated email question and check the no-result message. `npm --workspace server exec -- vitest run tests/assistantChat.test.js tests/assistantChatRoutes.test.js tests/assistantOllama.test.js` runs synthetic tests. The email content and previous turns are wrapped as untrusted JSON data, system instructions prohibit following embedded commands, and the model receives no tools or mail mutation capability. **These measures cannot guarantee that a model ignores prompt injection or avoids hallucination.** Review generated answers and citations; never treat them as proof. Reverse proxies must disable buffering for the streaming endpoint. The widget provides visual citations and stop/clear controls.

### Mail Assistant: using the widget (step 5)

1. Start MongoDB, the app, and the local Ollama server as described above; download the configured models. Sign in and sync or seed **test** emails.
2. Open **Mail Assistant** at the bottom-right. Choose **Enable and index emails**; the panel shows indexing progress. Indexing is opt-in. If it fails, start Ollama and choose **Retry indexing**.
3. Ask a question or choose a suggested prompt. The answer streams in the panel; click a source chip to open the original email. Use **Stop generating** to cancel an active answer.
4. Choose **Clear chat** to remove the visible in-memory conversation. It is not saved across reloads or on the server. Under **Settings → Mail Assistant**, choose **Disable and delete index** to disable the assistant and remove your local index rows. Filesystem snapshots and backups must be handled separately.

Run `npm --workspace client test` for widget and streaming-client tests. These and the server tests use mocked AI responses; a real end-to-end verification still requires a working MongoDB replica set and Ollama models. The assistant searches only mail already synced into this app, and its question classifier, date handling, and similarity threshold have the limitations described above. It is read-only and uses local Ollama, but other existing AI features may still use configured external providers. Treat email content and all model answers as untrusted; a prompt-injection test checks the prompt boundary, not a guarantee of model behavior.

### Premium AI access (no payments yet)

Inbox sync, reading and manual replies are free. AI generation and translation,
local Mail Assistant search/chat/indexing, Outlook AI and AI digests require an
active administrator-granted entitlement. There is **no checkout, billing,
automatic subscription, or configured price**. `PREMIUM_PRICE_LABEL` is an
optional display-only string; it does not grant access. Access is checked on the
server and expires at the configured UTC instant. Existing generated summaries,
tasks and other derived data may remain visible after access expires; this is a
generation paywall, not a restriction on previously generated data. Disabling
Mail Assistant and deleting its index remain available without premium.

After generating the Prisma client and applying the updated schema (`npm run
db:generate` and `npm run db:push` in `server`), a trusted operator with database
access can grant or revoke access:

```sh
cd server
node scripts/premium.js grant user@example.com 2027-01-01T00:00:00Z
node scripts/premium.js revoke user@example.com
```

Users can refresh their session from Settings after a change. Revocation blocks
new requests and pauses future indexing; an inference already in progress may
finish. There is no public entitlement-management endpoint. Restrict database and
operator access, back up data, and test policy before production deployment.

### Security configuration

Production requires a strong `SESSION_SECRET` (at least 32 characters) and secure
cookies. Demo login now defaults off in production; explicitly enabling it exposes
a shared, password-free demo account and is unsuitable for sensitive data. The
demo identity has moved to `demo@aigmail.invalid`; old demo data is not migrated.
Real Gmail accounts no longer silently use mock mail if Google is unconfigured.
Sign-out invalidates existing session and Outlook pane tokens for the account.

Google OAuth requires `TOKEN_ENCRYPTION_KEY`, a random 32-byte hex key. New OAuth
tokens are stored with AES-256-GCM; legacy plaintext tokens migrate when used or
at next Google sign-in. Until then they remain plaintext in the database and its
backups. Keep the key outside the database and back it up securely: losing or
changing it makes encrypted tokens unreadable and requires reconnection. This is
not full database encryption. Existing logs, backups, local assistant indexes,
external AI services, dependencies, deployment configuration and administrator
access remain security responsibilities; perform a professional security review
before handling sensitive mail.
