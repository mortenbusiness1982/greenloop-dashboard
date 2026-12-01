/* eslint-disable @typescript-eslint/no-require-imports -- Local dashboard browser regression. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.TEST_DASHBOARD_ORIGIN;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(['true', 'false'].includes(process.env.TEST_MARKETING_ENABLED));
const enabled = process.env.TEST_MARKETING_ENABLED === 'true';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [390, 900, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
        return route.fulfill({ status: 403, json: { error: 'navigation fixture only' } });
      });
      await page.addInitScript(() => {
        localStorage.setItem('greenloop_jwt', 'fixture.' + btoa(JSON.stringify({ role: 'admin', email: 'admin@example.invalid', exp: 4102444800 })) + '.fixture');
        localStorage.setItem('greenloop_dashboard_language', 'en');
      });
      await page.goto(origin + '/admin/outreach');
      const openDrawer = () => page.getByRole('button', { name: 'Open navigation' }).click();
      if (width === 390) await openDrawer();
      const nav = page.locator('nav:visible');
      await nav.locator('a[href="/admin/outreach"][aria-current="page"]').waitFor();
      assert.equal(await nav.locator('a[href="/admin/marketing"]').count(), Number(enabled));
      if (enabled) {
        const group = nav.getByRole('group', { name: 'Outreach', exact: true });
        assert.deepEqual(await group.locator('a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))), ['/admin/outreach', '/admin/marketing']);
        await group.getByRole('link', { name: 'Marketing', exact: true }).click();
        await page.waitForURL(origin + '/admin/marketing');
        if (width === 390) await openDrawer();
        await nav.locator('a[href="/admin/marketing"][aria-current="page"]').waitFor();
        assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
      }
      await page.close();
      console.log('PASS Marketing navigation: enabled=%s width=%d', enabled, width);
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
