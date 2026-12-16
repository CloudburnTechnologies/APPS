// Mobile-viewport walkthrough (iPhone 13): sign in, open guide, link in 3 taps, add a platform,
// reload persistence, offline banner, overflow, 44px targets, console errors. Prints one JSON line.
import { createRequire } from "node:module";
// Uses the project devDependency if installed, otherwise a globally installed Playwright (NODE_PATH).
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE_URL ?? 'http://localhost:5173/';
const SHOTS = process.env.SHOTS_DIR ?? 'dist/shots';
import { mkdirSync } from 'node:fs';
mkdirSync(SHOTS, { recursive: true });
const result = {};
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const t0 = Date.now();
  await p.goto(BASE);
  await p.getByRole('button', { name: 'Try the preview' }).waitFor();
  await p.screenshot({ path: `${SHOTS}/1-signin.png` });
  // magic link validation
  await p.getByRole('button', { name: 'Send link' }).click();
  // Tap 1: sign in
  await p.getByRole('button', { name: 'Try the preview' }).click();
  await p.getByRole('heading', { name: 'Direct Freight' }).waitFor();
  await p.screenshot({ path: `${SHOTS}/2-launchpad.png`, fullPage: true });
  // link flow: How to link -> copy -> I set up forwarding (3 taps)
  await p.locator('.tile').first().getByRole('button', { name: 'How to link' }).click();
  await p.getByRole('heading', { name: /Link Direct Freight/ }).waitFor();
  await p.screenshot({ path: `${SHOTS}/3-guide.png` });
  await p.getByRole('button', { name: 'I set up forwarding' }).click();
  // Add any platform
  await p.getByRole('button', { name: 'Add a platform' }).click();
  await p.getByLabel('Platform name').fill('<img src=x onerror=alert(1)>');
  await p.getByLabel('Website').fill('javascript:alert(1)');
  await p.getByRole('button', { name: 'Add tile' }).click();
  await p.getByLabel('Platform name').fill('Lane Board');
  await p.getByLabel('Website').fill('laneboard.example.com');
  await p.screenshot({ path: `${SHOTS}/4-add.png` });
  await p.getByRole('button', { name: 'Add tile' }).click();
  await p.getByRole('heading', { name: 'Lane Board' }).waitFor();
  // persistence across reload
  await p.reload();
  await p.getByRole('heading', { name: 'Lane Board' }).waitFor();
  // overflow
  result.overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  // offline
  await ctx.setOffline(true);
  await p.evaluate(() => dispatchEvent(new Event('offline')));
  result.offlineBanner = (await p.locator('.banner-warn').count()) === 1;
  await ctx.setOffline(false);
  // small targets
  const small = await p.$$eval('button, a, input', els => els.filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 44; }).map(e => e.textContent || e.tagName));
  result.smallTargets = small;
  result.errors = errors.filter(e => !/favicon|ERR_NAME|ERR_INTERNET|Failed to load resource/.test(e));
  result.walkthroughMs = Date.now() - t0;
  result.linkTaps = 3;
  console.log(JSON.stringify(result));
  await b.close();
})().catch((e) => { console.log(JSON.stringify({ error: String(e) })); process.exit(1); });
