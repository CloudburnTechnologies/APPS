// Builds the static, demo-data Command Bridge for Cloudflare (Workers static assets).
// It talks to no API: tickets, customers and alerts are the made-up demo set, so nothing about
// XIT customers leaves the PC. Put it behind Cloudflare Access (see README.md).
import fs from "node:fs";
import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname), web = path.resolve(here, "../../web"), out = path.join(here, "dist");
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, "brand"), { recursive: true });
const html = fs.readFileSync(path.join(web, "bridge.html"), "utf8").replace("<head>", '<head>\n  <meta name="xit-static" content="1">\n  <meta name="robots" content="noindex, nofollow">');
fs.writeFileSync(path.join(out, "index.html"), html);
for (const f of ["bridge.css", "bridge.js", "bridge-demo.js"]) fs.copyFileSync(path.join(web, f), path.join(out, f));
for (const f of fs.readdirSync(path.join(web, "brand"))) if (/\.svg$/.test(f)) fs.copyFileSync(path.join(web, "brand", f), path.join(out, "brand", f));
fs.writeFileSync(path.join(out, "_headers"), `/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`);
console.log("built", fs.readdirSync(out).join(", "));
