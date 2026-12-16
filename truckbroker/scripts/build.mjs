// Builds dist/. `--preview` makes one self-contained demo-mode HTML file (dist/preview.html).
// Public config (Supabase URL + anon key only) comes from env vars at build time.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs';

const preview = process.argv.includes('--preview');
const url = process.env.SUPABASE_URL ?? '';
const anon = process.env.SUPABASE_ANON_KEY ?? '';
if (/service_role/.test(anon)) throw new Error('Refusing to build: SUPABASE_ANON_KEY looks like a service role key.');

mkdirSync('dist', { recursive: true });
const result = await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'esm',
  splitting: !preview,
  minify: true,
  target: 'es2020',
  outdir: 'dist',
  write: !preview,
  entryNames: 'app',
  define: { __DEMO_ONLY__: preview ? 'true' : 'false' },
  logLevel: 'warning',
});

const html = readFileSync('index.html', 'utf8');
const fonts = {
  'overpass.woff2': 'node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2',
  'overpass-mono.woff2': 'node_modules/@fontsource/overpass-mono/files/overpass-mono-latin-500-normal.woff2',
};
let css = readFileSync('styles.css', 'utf8');
const cfg = `<script>window.TB_CONFIG=${JSON.stringify(url && anon ? { supabaseUrl: url, supabaseAnonKey: anon } : {})}</script>`;

if (preview) {
  const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
  for (const [name, src] of Object.entries(fonts)) css = css.replace(`./fonts/${name}`, `data:font/woff2;base64,${readFileSync(src).toString('base64')}`);
  const out = html
    .replace(/\s*<link rel="preload"[^>]*>/, '')
    .replace('<link rel="stylesheet" href="./styles.css">', `<style>${css}</style>`)
    .replace('<!--CONFIG-->', '<meta name="claude:search" content="TruckBroker.io Launchpad preview: a mobile app screen where truckers sign in, open load boards like Direct Freight and Trulos in one tap, and follow short guides to forward load alerts into one inbox. Dark theme with amber buttons and platform tiles."><script>window.TB_CONFIG={}</script>')
    .replace('<script type="module" src="./app.js"></script>', `<script type="module">${js}</script>`);
  writeFileSync('dist/preview.html', out);
  console.log('dist/preview.html', (out.length / 1024).toFixed(1), 'KB');
} else {
  writeFileSync('dist/index.html', html.replace('<!--CONFIG-->', cfg));
  writeFileSync('dist/styles.css', css);
  mkdirSync('dist/fonts', { recursive: true });
  for (const [name, src] of Object.entries(fonts)) cpSync(src, `dist/fonts/${name}`);
  if (existsSync('public')) cpSync('public', 'dist', { recursive: true });
  writeFileSync('dist/_headers', `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Permissions-Policy: geolocation=(self), camera=(), microphone=()\n`);
  console.log('dist/ built', url ? '(Supabase configured)' : '(demo mode: no SUPABASE_URL/SUPABASE_ANON_KEY)');
}
