import ExcelJS from "exceljs";
import fs from "fs";
import path from "path";
import type { Job } from "./types";
import { normalizeUrl } from "./url";

export { normalizeUrl };

export const FILE = path.join(process.cwd(), "data", "jobs.xlsx");

const COLUMNS: { header: string; key: keyof Job; width: number }[] = [
  { header: "Date added", key: "dateAdded", width: 12 },
  { header: "Title", key: "title", width: 34 },
  { header: "Company", key: "company", width: 24 },
  { header: "Location", key: "location", width: 20 },
  { header: "Mode", key: "mode", width: 10 },
  { header: "Match %", key: "score", width: 9 },
  { header: "Source", key: "source", width: 16 },
  { header: "Why it fits", key: "reason", width: 50 },
  { header: "URL", key: "url", width: 50 },
  { header: "Status", key: "status", width: 12 },
];

function text(v: any): string {
  if (v == null) return "";
  if (typeof v === "object") return String(v.hyperlink ?? v.text ?? v.result ?? "");
  return String(v);
}

async function openSheet(): Promise<{ wb: ExcelJS.Workbook; ws: ExcelJS.Worksheet }> {
  const wb = new ExcelJS.Workbook();
  if (fs.existsSync(FILE)) await wb.xlsx.readFile(FILE);
  let ws = wb.getWorksheet("Jobs");
  if (!ws) {
    ws = wb.addWorksheet("Jobs", { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    ws.getRow(1).font = { bold: true };
    ws.autoFilter = { from: "A1", to: "J1" };
  } else {
    // Re-attach keys after reading from disk.
    COLUMNS.forEach((c, i) => {
      ws!.getColumn(i + 1).key = c.key;
    });
  }
  return { wb, ws };
}

async function save(wb: ExcelJS.Workbook) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  await wb.xlsx.writeFile(FILE);
}

export async function readJobs(): Promise<Job[]> {
  if (!fs.existsSync(FILE)) return [];
  const { ws } = await openSheet();
  const jobs: Job[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const g = (i: number) => text(row.getCell(i).value);
    jobs.push({
      dateAdded: g(1), title: g(2), company: g(3), location: g(4), mode: g(5),
      score: Number(g(6)) || 0, source: g(7), reason: g(8), url: g(9), status: g(10) || "New",
    });
  });
  return jobs;
}

/** Appends jobs that are not already in the sheet. Returns the ones that were added. */
export async function appendJobs(jobs: Job[]): Promise<Job[]> {
  const { wb, ws } = await openSheet();
  const seen = new Set<string>();
  ws.eachRow((row, n) => {
    if (n > 1) seen.add(normalizeUrl(text(row.getCell(9).value)));
  });

  const added: Job[] = [];
  for (const j of jobs) {
    const key = normalizeUrl(j.url);
    if (seen.has(key)) continue;
    seen.add(key);
    const row = ws.addRow({ ...j });
    row.getCell(9).value = { text: j.url, hyperlink: j.url };
    row.getCell(9).font = { color: { argb: "FF1D6F42" }, underline: true };
    added.push(j);
  }
  if (added.length) await save(wb);
  return added;
}

export async function updateStatus(url: string, status: string): Promise<boolean> {
  const { wb, ws } = await openSheet();
  const target = normalizeUrl(url);
  let found = false;
  ws.eachRow((row, n) => {
    if (n > 1 && normalizeUrl(text(row.getCell(9).value)) === target) {
      row.getCell(10).value = status;
      found = true;
    }
  });
  if (found) await save(wb);
  return found;
}

/** Builds an .xlsx file in memory from a list of jobs (used by the shared web app). */
export async function buildWorkbook(jobs: Job[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Jobs", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: "A1", to: "J1" };
  for (const j of jobs) {
    const row = ws.addRow({ ...j });
    if (/^https?:\/\//.test(j.url)) {
      row.getCell(9).value = { text: j.url, hyperlink: j.url };
      row.getCell(9).font = { color: { argb: "FF1D6F42" }, underline: true };
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
