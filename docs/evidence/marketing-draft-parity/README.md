# Browser comparison

The original Outreach screen and the private Marketing queue were opened in
separate temporary Chrome contexts against a loopback production build. Both
used the same three invented companies, labels and dates. The browser fixture
intercepts data requests, rejects writes and blocks external hosts. The
Outreach template's static signature is masked in its record screenshots.

| Viewport and language | Original queue | Private queue | Original record | Private record | PDF preview |
|---|---|---|---|---|---|
| Desktop, English, 1440 × 960 | [Outreach](desktop-outreach-queue.png) | [Marketing](desktop-marketing-queue.png) | [Outreach](desktop-outreach-record.png) | [Marketing](desktop-marketing-record.png) | [PDF](desktop-marketing-pdf.png) |
| Mobile, Spanish, 390 × 844 | [Outreach](mobile-outreach-queue.png) | [Marketing](mobile-marketing-queue.png) | [Outreach](mobile-outreach-record.png) | [Marketing](mobile-marketing-record.png) | [PDF](mobile-marketing-pdf.png) |

Measured in CSS pixels: both desktop lists start at x=244 and span 1176;
both mobile lists start at x=12 and span 366. Search fields measure
386.7 × 32 on desktop and 366 × 44 on mobile in both views. The header uses
the same computed font size and weight in each pair. The private rows are
shorter (90 vs 147 pixels) because there is no recipient, contact-quality
badge or action column. No synthetic lifecycle or campaign data fills the gap.

The browser comparison also checks company/date filtering, file details,
rendered PDF, focus restoration, and horizontal fit. To regenerate, build with
MARKETING_DASHBOARD_ENABLED=true and MARKETING_OWNER_DRAFTS_ENABLED=true,
then run tests/marketingDraftParity.browser.cjs with Node and Playwright.
The test starts and stops its own loopback server and overwrites these PNGs.
