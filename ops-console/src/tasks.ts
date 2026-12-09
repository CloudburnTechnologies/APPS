import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { config } from "./config.js";
import { TaskLog } from "./tasklog.js";
import type { Classification } from "./policy.js";

export type TaskStatus = "queued" | "running" | "waiting_approval" | "done" | "failed" | "cancelled";

export interface Approval {
  id: string; taskId: string; tool: string; input: unknown;
  target?: string; classification: Classification; summary: string;
  status: "pending" | "approved" | "denied"; decidedBy?: string; decidedAt?: string; note?: string;
  createdAt: string;
}

export interface Task {
  id: string; title: string; prompt: string; requestedBy: string;
  ticketId?: number; status: TaskStatus; createdAt: string; finishedAt?: string;
  logFile: string; summary?: string; findings?: unknown[]; reportFile?: string; error?: string;
}

export const bus = new EventEmitter();
bus.setMaxListeners(100);

const dbFile = () => path.join(config.dataDir, "tasks.json");
const state: { tasks: Task[]; approvals: Approval[] } =
  fs.existsSync(dbFile()) ? JSON.parse(fs.readFileSync(dbFile(), "utf8")) : { tasks: [], approvals: [] };

// Anything that was mid-flight when the server stopped is marked failed, never silently resumed.
for (const t of state.tasks) if (t.status === "running" || t.status === "waiting_approval" || t.status === "queued") { t.status = "failed"; t.error = "server restarted during task"; }
for (const a of state.approvals) if (a.status === "pending") { a.status = "denied"; a.note = "expired on server restart"; }
persist();

function persist() { fs.writeFileSync(dbFile(), JSON.stringify(state, null, 2)); }
const logs = new Map<string, TaskLog>();
const waiters = new Map<string, (a: Approval) => void>();

export const tasks = {
  create(title: string, prompt: string, requestedBy: string, ticketId?: number) {
    const id = `T${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex")}`;
    const log = new TaskLog(id, title, requestedBy);
    log.info(`prompt: ${prompt}`);
    if (ticketId) log.info(`ninja_ticket=${ticketId}`);
    logs.set(id, log);
    const t: Task = { id, title, prompt, requestedBy, ticketId, status: "queued", createdAt: new Date().toISOString(), logFile: log.file };
    state.tasks.unshift(t); persist(); bus.emit("task", t);
    return { task: t, log };
  },
  get: (id: string) => state.tasks.find(t => t.id === id),
  list: (n = 100) => state.tasks.slice(0, n),
  log: (id: string) => logs.get(id),
  update(id: string, patch: Partial<Task>) {
    const t = tasks.get(id); if (!t) return;
    Object.assign(t, patch); persist(); bus.emit("task", t);
  },

  /** Parks the agent until the admin decides. Resolves with the decided approval. */
  requestApproval(a: Omit<Approval, "id" | "status" | "createdAt">): Promise<Approval> {
    const ap: Approval = { ...a, id: crypto.randomUUID(), status: "pending", createdAt: new Date().toISOString() };
    state.approvals.unshift(ap); persist();
    tasks.update(a.taskId, { status: "waiting_approval" });
    logs.get(a.taskId)?.approval(`REQUESTED id=${ap.id} tool=${a.tool} gates=${a.classification.gates.join(",")} reasons=${a.classification.reasons.join("; ")} :: ${a.summary}`);
    bus.emit("approval", ap);
    return new Promise(res => waiters.set(ap.id, res));
  },
  decide(approvalId: string, approve: boolean, by: string, note?: string) {
    const ap = state.approvals.find(a => a.id === approvalId);
    if (!ap || ap.status !== "pending") throw new Error("approval not pending");
    Object.assign(ap, { status: approve ? "approved" : "denied", decidedBy: by, decidedAt: new Date().toISOString(), note });
    persist();
    logs.get(ap.taskId)?.approval(`${ap.status.toUpperCase()} id=${ap.id} by=${by}${note ? ` note="${note}"` : ""}`);
    tasks.update(ap.taskId, { status: "running" });
    bus.emit("approval", ap);
    waiters.get(ap.id)?.(ap); waiters.delete(ap.id);
    return ap;
  },
  approvals: (status?: Approval["status"]) => state.approvals.filter(a => !status || a.status === status),
};
