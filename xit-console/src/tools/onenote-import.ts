/**
 * Imports every OneNote notebook you can read into documentation/onenote/
 * as Markdown (one file per page, images saved alongside).
 *
 * Prereq: sign in to the dashboard once as the admin (grants Notes.Read.All
 * through the delegated Microsoft sign-in; OneNote no longer supports app-only
 * access). Then run:  npm run onenote:import  [-- --notebook "Name"]
 * Re-running is safe: pages whose lastModifiedDateTime has not changed are skipped.
 */
import fs from "node:fs";
import path from "node:path";
import TurndownService from "turndown";
import { config } from "../config.js";
import { microsoft } from "../connectors/graph.js";

const OUT = path.join(config.docsDir, "onenote");
const only = process.argv.includes("--notebook") ? process.argv[process.argv.indexOf("--notebook") + 1] : undefined;
const td = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
const safe = (s: string) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "untitled";
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function get(url: string, raw = false): Promise<any> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(url.startsWith("http") ? url : `https://graph.microsoft.com/v1.0${url}`, { headers: { authorization: `Bearer ${await microsoft.token()}` } });
    if (r.status === 429 || r.status >= 500) { const wait = Number(r.headers.get("retry-after") ?? 2 ** attempt * 5) * 1000; console.warn(`  throttled (${r.status}), waiting ${wait / 1000}s`); await sleep(wait); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}: ${(await r.text()).slice(0, 300)}`);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
  }
  throw new Error(`gave up after retries: ${url}`);
}
async function all(url: string) { const out: any[] = []; let next: string | undefined = url; while (next) { const p = await get(next); out.push(...p.value); next = p["@odata.nextLink"]; } return out; }

const stateFile = path.join(OUT, ".import-state.json");
fs.mkdirSync(OUT, { recursive: true });
const state: Record<string, string> = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};

const sections = await all("/me/onenote/sections?$expand=parentNotebook($select=displayName),parentSectionGroup($select=displayName)&$top=100");
let pages = 0, skipped = 0, failed = 0;
for (const sec of sections) {
  const nb = sec.parentNotebook?.displayName ?? "Notebook";
  if (only && nb !== only) continue;
  const dir = path.join(OUT, safe(nb), ...(sec.parentSectionGroup ? [safe(sec.parentSectionGroup.displayName)] : []), safe(sec.displayName));
  fs.mkdirSync(dir, { recursive: true });
  console.log(`${nb} / ${sec.displayName}`);
  const list = await all(`/me/onenote/sections/${sec.id}/pages?$select=id,title,lastModifiedDateTime,createdDateTime&$top=100`);
  for (const p of list) {
    if (state[p.id] === p.lastModifiedDateTime) { skipped++; continue; }
    try {
      let html: string = await get(`/me/onenote/pages/${p.id}/content`);
      const assets = path.join(dir, "_assets"); let n = 0;
      for (const m of [...html.matchAll(/<img[^>]+src="([^"]+)"/g)]) {
        const src = m[1].replace(/&amp;/g, "&");
        if (!src.startsWith("https://graph.microsoft.com")) continue;
        fs.mkdirSync(assets, { recursive: true });
        const file = `${safe(p.title)}_${++n}.png`;
        try { fs.writeFileSync(path.join(assets, file), await get(src, true)); html = html.split(m[1]).join(`_assets/${encodeURIComponent(file)}`); } catch (e) { console.warn(`  image failed: ${(e as Error).message}`); }
      }
      const md = `---\ntitle: ${JSON.stringify(p.title ?? "")}\nnotebook: ${JSON.stringify(nb)}\nsection: ${JSON.stringify(sec.displayName)}\ncreated: ${p.createdDateTime}\nmodified: ${p.lastModifiedDateTime}\nsource: onenote\n---\n\n# ${p.title ?? "Untitled"}\n\n${td.turndown(html)}\n`;
      fs.writeFileSync(path.join(dir, `${safe(p.title ?? "untitled")}.md`), md);
      state[p.id] = p.lastModifiedDateTime; pages++;
      fs.writeFileSync(stateFile, JSON.stringify(state));
      await sleep(400); // stay under OneNote API throttling
    } catch (e) { failed++; console.error(`  FAILED ${p.title}: ${(e as Error).message}`); }
  }
}
console.log(`\nImported ${pages} page(s), ${skipped} unchanged, ${failed} failed -> ${OUT}`);
