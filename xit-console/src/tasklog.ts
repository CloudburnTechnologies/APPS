import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * Plain-text task log. One .txt per task under data/logs/YYYY/MM/.
 * Every line carries a hash chained to the previous line, so any later edit
 * to the file is detectable (verifyLog). Secrets are redacted before writing.
 */

const redactions = new Set<string>();
export function registerSecretForRedaction(v: string) { if (v && v.length >= 6) redactions.add(v); }

function redact(s: string) {
  let out = s;
  for (const r of redactions) out = out.split(r).join("[REDACTED]");
  // Bearer tokens / obvious secrets that slipped through
  return out.replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/g, "$1[REDACTED]");
}

export class TaskLog {
  readonly file: string;
  private prev = "GENESIS";

  constructor(public readonly taskId: string, title: string, requestedBy: string) {
    const d = new Date();
    const dir = path.join(config.logsDir, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"));
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, `${d.toISOString().slice(0, 10)}_${taskId}.txt`);
    this.write("TASK", `${title}`);
    this.write("TASK", `requested_by=${requestedBy} task_id=${taskId}`);
  }

  write(kind: string, msg: string) {
    const ts = new Date().toISOString();
    const body = `${ts} [${kind.padEnd(8)}] ${redact(msg)}`;
    const h = crypto.createHash("sha256").update(this.prev + body).digest("hex").slice(0, 16);
    this.prev = h;
    fs.appendFileSync(this.file, `${body}  #${h}\n`);
  }

  info(m: string) { this.write("INFO", m); }
  cmd(target: string, m: string) { this.write("COMMAND", `target=${target} ${m}`); }
  output(m: string) { this.write("OUTPUT", m); }
  approval(m: string) { this.write("APPROVAL", m); }
  error(m: string) { this.write("ERROR", m); }

  read() { return fs.readFileSync(this.file, "utf8"); }
}

/** Returns the first tampered line number, or 0 if the chain is intact. */
export function verifyLog(file: string): number {
  let prev = "GENESIS";
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(.*)  #([0-9a-f]{16})$/s);
    if (!m) return i + 1;
    const h = crypto.createHash("sha256").update(prev + m[1]).digest("hex").slice(0, 16);
    if (h !== m[2]) return i + 1;
    prev = h;
  }
  return 0;
}
