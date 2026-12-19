import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * Claude usage + cost meter. Every API response's usage is recorded per task.
 * Prices are USD per 1M tokens (Anthropic list prices; update here if they change).
 * Budgets: crossing the monthly budget, or a single task's cap, raises a "cost"
 * approval before the agent spends more.
 */
export const PRICES: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-fable-5-2": { in: 8, out: 40, cacheRead: 0.2, cacheWrite: 10 },
};

export interface UsageRow { at: string; taskId: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number; usd: number }
export interface Settings { monthlyBudgetUsd: number; perTaskCapUsd: number }

const file = () => path.join(config.dataDir, "usage.json");
const settingsFile = () => path.join(config.dataDir, "settings.json");
const rows: UsageRow[] = fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), "utf8")) : [];

export function getSettings(): Settings {
  const d: Settings = { monthlyBudgetUsd: 50, perTaskCapUsd: 2 };
  return fs.existsSync(settingsFile()) ? { ...d, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) } : d;
}
export function saveSettings(s: Partial<Settings>) {
  const next = { ...getSettings(), ...s };
  if (!(next.monthlyBudgetUsd >= 0) || !(next.perTaskCapUsd >= 0)) throw new Error("budgets must be >= 0");
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2)); return next;
}

export function costOf(model: string, u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const input = u.input_tokens ?? 0, output = u.output_tokens ?? 0, cacheRead = u.cache_read_input_tokens ?? 0, cacheWrite = u.cache_creation_input_tokens ?? 0;
  const usd = (input * p.in + output * p.out + cacheRead * p.cacheRead + cacheWrite * p.cacheWrite) / 1e6;
  return { input, output, cacheRead, cacheWrite, usd };
}

export const usage = {
  record(taskId: string, model: string, u: Parameters<typeof costOf>[1]) {
    const c = costOf(model, u);
    const row: UsageRow = { at: new Date().toISOString(), taskId, model, ...c };
    rows.push(row); fs.writeFileSync(file(), JSON.stringify(rows)); return row;
  },
  taskUsd: (taskId: string) => rows.filter(r => r.taskId === taskId).reduce((a, r) => a + r.usd, 0),
  monthUsd(d = new Date()) { const m = d.toISOString().slice(0, 7); return rows.filter(r => r.at.startsWith(m)).reduce((a, r) => a + r.usd, 0); },
  summary() {
    const s = getSettings(); const month = usage.monthUsd();
    const byDay: Record<string, number> = {};
    for (const r of rows) byDay[r.at.slice(0, 10)] = (byDay[r.at.slice(0, 10)] ?? 0) + r.usd;
    return { monthUsd: +month.toFixed(4), budgetUsd: s.monthlyBudgetUsd, perTaskCapUsd: s.perTaskCapUsd, pctOfBudget: s.monthlyBudgetUsd ? Math.round((100 * month) / s.monthlyBudgetUsd) : 0, last30: Object.entries(byDay).slice(-30).map(([day, usd]) => ({ day, usd: +usd.toFixed(4) })) };
  },
};
