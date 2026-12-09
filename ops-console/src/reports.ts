import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { config } from "./config.js";
import type { Task } from "./tasks.js";

/** PDF reports, generated on demand (per task, or for a date range). */

function header(doc: PDFKit.PDFDocument, title: string, sub: string) {
  doc.fillColor("#0b1220").fontSize(20).text("CloudBurn Ops Console", { continued: false });
  doc.fillColor("#d97757").fontSize(14).text(title);
  doc.fillColor("#555").fontSize(9).text(sub).moveDown();
  doc.moveTo(doc.x, doc.y).lineTo(560, doc.y).strokeColor("#ddd").stroke().moveDown();
}

const sevColor: Record<string, string> = { critical: "#c0392b", warning: "#d68910", info: "#2471a3" };

function writeTask(doc: PDFKit.PDFDocument, t: Task, includeLog: boolean) {
  doc.fillColor("#000").fontSize(12).text(`${t.title}`, { underline: true });
  doc.fontSize(9).fillColor("#444").text(`Task ${t.id} · ${t.status} · requested ${t.createdAt} by ${t.requestedBy}${t.ticketId ? ` · Ninja ticket #${t.ticketId}` : ""}`);
  doc.moveDown(0.5).fillColor("#000").fontSize(10).text(t.summary ?? t.error ?? "(no summary)");
  const findings = (t.findings ?? []) as { severity: string; device: string; finding: string; action: string }[];
  if (findings.length) {
    doc.moveDown(0.5).fontSize(11).text("Findings");
    for (const f of findings) {
      doc.fontSize(9).fillColor(sevColor[f.severity] ?? "#000").text(`[${f.severity.toUpperCase()}] ${f.device}`, { continued: true })
        .fillColor("#000").text(`  ${f.finding}`);
      doc.fillColor("#555").text(`    → ${f.action}`);
    }
  }
  if (includeLog && fs.existsSync(t.logFile)) {
    doc.addPage().fontSize(11).fillColor("#000").text(`Execution log (${path.basename(t.logFile)})`).moveDown(0.3);
    doc.font("Courier").fontSize(6.5).fillColor("#222").text(fs.readFileSync(t.logFile, "utf8"));
    doc.font("Helvetica");
  }
  doc.moveDown();
}

function render(file: string, build: (doc: PDFKit.PDFDocument) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 50, info: { Title: path.basename(file), Author: "CloudBurn Ops Console" } });
    const out = fs.createWriteStream(file);
    out.on("finish", () => resolve(file)).on("error", reject);
    doc.pipe(out); build(doc); doc.end();
  });
}

export function buildTaskReport(t: Task) {
  const file = path.join(config.reportsDir, `${t.id}.pdf`);
  return render(file, doc => { header(doc, "Task report", `Generated ${new Date().toLocaleString()}`); writeTask(doc, t, true); });
}

export function buildRangeReport(list: Task[], from: string, to: string) {
  const file = path.join(config.reportsDir, `summary_${from}_${to}_${Date.now()}.pdf`);
  return render(file, doc => {
    header(doc, `Operations summary ${from} → ${to}`, `${list.length} tasks · generated ${new Date().toLocaleString()}`);
    const by = (s: string) => list.filter(t => t.status === s).length;
    doc.fontSize(10).text(`Done: ${by("done")}   Failed: ${by("failed")}   Other: ${list.length - by("done") - by("failed")}`).moveDown();
    for (const t of list) writeTask(doc, t, false);
  });
}
