# Private Marketing drafts

This dashboard branch is based on db304c4. It does not import pending-machine
changes, Outlook/Gmail, Outreach data, operator grants or a sending workflow.
Private document drafts are distinct from the existing Marketing proposal review.

## Flags and session

Dashboard server only (no NEXT_PUBLIC flag or new secret):

| Variable | Requirement |
|---|---|
| MARKETING_DASHBOARD_ENABLED | Existing flag must be exactly true at build and runtime. Statically rendered dashboard pages retain the navigation setting from the build. |
| MARKETING_OWNER_DRAFTS_ENABLED | New opt-in, exactly true. Controls both page and BFF. Unset is off. |
| MARKETING_API_ORIGIN | Fixed trusted HTTPS Marketing API origin, no path or credentials. Plain HTTP is for loopback fixtures only. |

The separate API must be configured by its owner. Its approved owner-upload
flag (MARKETING_OWNER_UPLOAD_ENABLED), Marketing enablement and dedicated
database configuration are not dashboard settings. The BFF checks the existing
bearer's live capabilities before every private request; the API must enforce
owner identity and owner-scoped database access on each operation. A browser
capability check or a dashboard admin role is not authority.

An agent may prepare the JSON file outside the owner session. Only the owner
selects/attaches that file, previews every page and confirms the upload in an
owner-controlled browser out of agent reach. No agent drives or attaches to
that session, including to fill the file input. Cancel and file selection never
POST. Trusted-click and active-gesture checks prevent ordinary scripted clicks;
they **do not authenticate a human** against an automation driver controlling
the owner's browser. The existing session uses the dashboard's existing JWT
storage. Do not give an agent arbitrary script execution, browser debugging,
credential access, or control over confirmation in that session. Deployment
requires this separation; do not enable this on the assumption that a click
proves identity. The Marketing page denies framing (CSP and X-Frame-Options).

Use HTTPS, validate Host at trusted ingress and preserve the external scheme.
Do not log request/response bodies, authorization headers or private search
text. There is no machine fallback. Sensitive technical signoff and explicit
owner activation are separate; this change does not configure any live system.

## Packet and reconciliation

A JSON object with exactly draft_id, company, title, email_text, email_sha256,
pdf_base64 and pdf_sha256. Use a canonical lowercase UUID, canonical base64 and
lowercase SHA-256 hex. Hash the exact UTF-8 email (including its line endings)
and decoded PDF bytes. Do not substitute normalized text, HTML or rendered
pixels. Limits: 3 MiB JSON, 2 MiB PDF, 20,000 email characters and 200 per
label. The renderer is local PDF.js canvas with no interactive document layer.
Upload confirmation requires successful preview of all pages (1–8 inclusive)
and remains disabled while rendering or after an error;
download returns the verified original bytes.

Only GET list, GET detail, GET PDF and POST collection are allowed under the
private route. Independent detail and PDF reads verify the exact labels, full
email text, hashes and no-send state. An uncertain result offers read-only
reconciliation; never invent a replacement ID. The API must handle an identical
ID idempotently and reject conflicting contents, including across reloads. No
packet or receipt is written to browser storage. Only the draft UUID appears in
the deep link. Temporary download object URLs are revoked when preview closes.

## Outreach parity

Reference: components/admin/AdminOutreachWorkspace.tsx (navigation, filters,
selectable rows and selected-record preview). Marketing uses its own API and
owner permission. The private view has Drafts/count, company/title search,
company and creation-date filters, English/Spanish labels, selection, a responsive list and preview, refresh, PDF navigation, a detail
link and return to list. Search covers returned records (API currently caps
the list at 250), not global Outreach search.

Not implemented: Outreach audience/campaign filters, server-side pagination,
research and editor tabs, recipient metadata, lifecycle buckets, sent archive,
bulk actions, editing, deleting, approval, test-send and sending. The private
document contract does not supply these data or authorize these actions.

## Local verification

Run the Node tests in test/marketingOwnerProxy.test.mjs and test/marketingProxy.test.mjs.
Run tests/marketingOwnerDocuments.browser.test.cjs with Node and Playwright
(PLAYWRIGHT_MODULE can point to an existing installation). It starts an isolated
loopback Next server and API fixture, uses a disposable browser with synthetic
sessions, and stops both servers. No production service or owner record is used.
