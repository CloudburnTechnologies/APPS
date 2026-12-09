import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import type { Gate } from "./policy.js";

export interface ScriptMode { readOnly: boolean; gates: Gate[] }
export interface LibraryScript {
  id: string; title: string; description: string; file: string;
  modes: Record<string, ScriptMode>;
  /** NinjaOne script id after the script is uploaded to Ninja's library (data/script-map.json) */
  ninjaScriptId?: number;
}

const mapFile = () => path.join(config.dataDir, "script-map.json");
export function scriptMap(): Record<string, number> {
  return fs.existsSync(mapFile()) ? JSON.parse(fs.readFileSync(mapFile(), "utf8")) : {};
}
export function setScriptMap(id: string, ninjaScriptId: number) {
  const m = scriptMap(); m[id] = ninjaScriptId;
  fs.writeFileSync(mapFile(), JSON.stringify(m, null, 2));
}

export function loadLibrary(): LibraryScript[] {
  const map = scriptMap();
  return fs.readdirSync(config.scriptsDir).filter(f => f.endsWith(".ps1")).flatMap(f => {
    const text = fs.readFileSync(path.join(config.scriptsDir, f), "utf8");
    const m = text.match(/OPS-META:\s*(\{.*\})/);
    if (!m) return [];
    const meta = JSON.parse(m[1]);
    return [{ ...meta, file: f, ninjaScriptId: map[meta.id] ?? map[f] }];
  });
}

/** Pulls the machine-readable block our scripts print after ===OPS-RESULT=== */
export function parseResult(output: string): unknown {
  const i = output.lastIndexOf("===OPS-RESULT===");
  if (i < 0) return undefined;
  try { return JSON.parse(output.slice(i + 16).trim().split("\n")[0]); } catch { return undefined; }
}
