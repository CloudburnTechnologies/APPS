import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * Recurring agent tasks (e.g. nightly health sweep). Runs in-process; a schedule
 * fires at most once per minute slot. Scheduled tasks go through the same gates:
 * anything gated waits in the approval queue until you decide.
 * Times are in OPS_TZ. days: 0=Sun..6=Sat.
 */
export interface Schedule { id: string; name: string; prompt: string; time: string; days: number[]; enabled: boolean; lastRun?: string; ticketId?: number }

const file = () => path.join(config.dataDir, "schedules.json");
const load = (): Schedule[] => (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), "utf8")) : []);
const save = (s: Schedule[]) => fs.writeFileSync(file(), JSON.stringify(s, null, 2));

export const schedules = {
  list: load,
  upsert(s: Omit<Schedule, "id"> & { id?: string }) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw new Error("time must be HH:MM");
    if (!s.days?.length || s.days.some(d => d < 0 || d > 6)) throw new Error("days must be 0-6");
    if (!s.prompt?.trim()) throw new Error("prompt required");
    const all = load(); const id = s.id ?? crypto.randomBytes(4).toString("hex");
    const i = all.findIndex(x => x.id === id); const row = { ...all[i], ...s, id } as Schedule;
    if (i >= 0) all[i] = row; else all.push(row);
    save(all); return row;
  },
  remove(id: string) { save(load().filter(s => s.id !== id)); },
};

export function localNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: config.businessHours.tz, hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map(x => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { hhmm: `${p.hour === "24" ? "00" : p.hour}:${p.minute}`, day, slot: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` };
}

/** Returns the schedules due in this minute and stamps them so they don't fire twice. */
export function dueNow(d = new Date()): Schedule[] {
  const n = localNow(d); const all = load(); const due: Schedule[] = [];
  for (const s of all) if (s.enabled && s.time === n.hhmm && s.days.includes(n.day) && s.lastRun !== n.slot) { s.lastRun = n.slot; due.push(s); }
  if (due.length) save(all);
  return due;
}
