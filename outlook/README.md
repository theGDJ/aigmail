# Outlook task-pane add-in (preview)

This add-in analyzes the currently open **message in read mode**. It uses Office.js to read its plain-text body and metadata, displays an in-memory summary, and opens an editable Outlook reply. It does not send mail, sync a mailbox, fetch attachment contents, or save the message or analysis in this project's database. It is not an Outlook/Graph mailbox provider or a Microsoft SSO implementation.

## Prerequisites and deployment

- A supported Outlook client and mailbox where custom add-ins are allowed. The sign-in flow requires Office's `DialogOrigin` 1.1 support; if unavailable the pane refuses to sign in. Test the actual client and tenant policy before rollout.
- A working deployment of this app (Node, MongoDB replica set, generated Prisma client, and an existing app account). The app currently supports Google sign-in or a **shared demo** identity, not Microsoft sign-in. Google sign-in requests the Gmail permissions of the main app even though the Outlook add-in does not use Gmail. Never use the shared demo for sensitive messages, and disable demo login in production (`ENABLE_DEMO_LOGIN=false`).
- A single publicly reachable **HTTPS origin**, with a certificate trusted by the Outlook client. Serve the built React app and its `/outlook/icon-*.png` assets there. Route `/api`, `/auth`, `/outlook-api`, and `/health` to the Express backend on that same origin. All other frontend paths, including `/outlook`, `/outlook-auth`, `/login`, and `/dashboard`, must return the SPA index. Do not serve an SPA fallback for API paths.
- Configure `CLIENT_ORIGIN` to that HTTPS origin, `COOKIE_SECURE=true`, a strong `SESSION_SECRET`, and the appropriate Google callback URI (`https://your-origin/auth/google/callback`) in both the server environment and Google OAuth configuration. The OAuth redirect must return to the same origin used in the manifest. If an external AI key is configured, message content is sent to that AI provider.
- Allow Outlook to frame the frontend task pane: the **frontend host/reverse proxy** must not send `X-Frame-Options: DENY` or `SAMEORIGIN` on the pane HTML. If using CSP, configure `frame-ancestors` for the Outlook hosts your deployment supports, and allow Office.js from `https://appsforoffice.microsoft.com`. Do not weaken security headers globally for unrelated pages. Ensure the Outlook client can load Office.js and reach your deployment. The API remains authenticated independently of framing.

For local development, Vite proxies `/api`, `/auth`, and `/outlook-api` to port 4000; Outlook still needs to reach Vite through HTTPS, and Google OAuth and `CLIENT_ORIGIN` must match that origin. The platform preview is not a substitute for a configured production deployment.

## Generate and sideload the manifest

```bash
node outlook/generate-manifest.mjs https://your-app.example
```

This writes `outlook/manifest.generated.xml` (ignored by Git). Supply an origin only, without a trailing path. Upload that XML using your Outlook client's custom add-in/sideload interface or your Microsoft 365 administrator's deployment process. Availability and sideload steps vary by client and organization; consult Microsoft's current Outlook add-in documentation. Open a received message and choose **Summarize** from its add-in commands. The manifest uses `ReadItem` permission.

## Use and privacy

1. Open the pane and click **Sign in to the app**. The Office dialog authenticates to the existing app; it returns a 15-minute, scoped bearer token to the pane in memory. The pane validates the dialog's origin. When it expires, sign in again. This token is separate from the app session and is not immediately revoked on app logout; it expires after 15 minutes.
2. Review the data notice and opt in for the current message, then select **Analyze email** or **Draft reply**. Switching items resets consent and results where Outlook supports item-change events. The pane never automatically reads or sends message content to the server.
3. Review and edit the draft, then choose **Open Outlook reply**. Outlook opens a reply; the user decides whether to send it. AI output and phishing indicators are decision support, not guarantees.

Only message text and basic metadata are submitted; the pane caps text at 50,000 characters and the AI prompt uses less, so long messages may be incomplete. Attachment contents are not included. The app does not persist these requests or results, but network infrastructure and configured AI providers have their own logging and retention policies. Review those policies before processing sensitive information.

## Current limitations

This is a first integration, not a production-certified add-in: there is no Microsoft identity integration, Graph sync, conversation-level analysis, task persistence, compose-mode support, or attachment analysis. It has not been verified against every Outlook client, sideload policy, browser cookie policy, or Microsoft manifest validator. Automated tests cover the new endpoint contract; an actual Outlook end-to-end test and deployment security review are still required.
