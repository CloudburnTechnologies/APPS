// Automated half of the loop scorecard. Writes scorecard.json; the reviewer adds judgement scores.
import { execSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const run = (cmd) => {
  try {
    return { ok: true, out: execSync(cmd, { stdio: 'pipe', encoding: 'utf8' }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

const card = { at: new Date().toISOString() };
card.typecheck = run('npx tsc --noEmit').ok;
card.lint = run('npx eslint .').ok;
const t = run('npm test --silent');
card.tests = { ok: t.ok, pass: Number(/# pass (\d+)/.exec(t.out)?.[1] ?? 0), fail: Number(/# fail (\d+)/.exec(t.out)?.[1] ?? 0) };
card.build = run('node scripts/build.mjs').ok;

// Secure: nothing secret-looking in the client bundle.
const bundle = readdirSync('dist').filter((f) => f.endsWith('.js') || f.endsWith('.html')).map((f) => readFileSync(`dist/${f}`, 'utf8')).join('\n');
card.secretsInClient = ['SERVICE_ROLE', 'service_role', 'GHL_TOKEN', 'sk-ant-', 'pit-'].filter((s) => bundle.includes(s));

// Mobile walkthrough + Lighthouse need a server and a browser; skipped (null) if unavailable.
const server = spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT: '5179' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const m = run('BASE_URL=http://localhost:5179/ node scripts/mobile-check.mjs');
try { card.mobile = JSON.parse(m.out.trim().split('\n').pop()); } catch { card.mobile = null; }
const lh = run('npx --no-install lighthouse http://localhost:5179/ --form-factor=mobile --only-categories=performance,accessibility --output=json --quiet --chrome-flags="--headless --no-sandbox"');
try {
  const r = JSON.parse(lh.out);
  card.lighthouse = { performance: Math.round(r.categories.performance.score * 100), accessibility: Math.round(r.categories.accessibility.score * 100), lcp: r.audits['largest-contentful-paint'].displayValue };
} catch { card.lighthouse = null; }
server.kill();

writeFileSync('scorecard.json', JSON.stringify(card, null, 2));
console.log(JSON.stringify(card, null, 2));
process.exit(card.typecheck && card.lint && card.tests.ok && card.build && card.secretsInClient.length === 0 ? 0 : 1);
