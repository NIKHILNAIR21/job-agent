"use client";

import { useEffect, useMemo, useState } from "react";
import { STATUSES, type Job, type Profile } from "@/lib/types";
import { normalizeUrl } from "@/lib/url";

type Form = {
  titles: string;
  skills: string;
  yearsExperience: string;
  location: string;
  workMode: Profile["workMode"];
  minScore: string;
  model: string;
};

const DEFAULT_FORM: Form = {
  titles: "Frontend Engineer, React Developer",
  skills: "React, TypeScript",
  yearsExperience: "2",
  location: "",
  workMode: "any",
  minScore: "70",
  model: "gemini-3.5-flash-lite",
};

const K = { jobs: "ja:jobs", form: "ja:form", keys: "ja:keys" };
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function read<T>(key: string, fallback: T, store: Storage = localStorage): T {
  try {
    const v = store.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function Home() {
  const [ready, setReady] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const [anthropicKey, setAnthropicKey] = useState("");
  const [serpKey, setSerpKey] = useState("");
  const [remember, setRemember] = useState(false);
  const [running, setRunning] = useState(false);
  const [parsingResume, setParsingResume] = useState(false);
  const [resumeName, setResumeName] = useState("");
  const [resumeSummary, setResumeSummary] = useState("");
  const [message, setMessage] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  // Load everything from this browser once; seed from data/jobs.xlsx if empty.
  useEffect(() => {
    const localJobs = read<Job[]>(K.jobs, []);
    setJobs(localJobs);
    setForm({ ...DEFAULT_FORM, ...read<Partial<Form>>(K.form, {}) });
    const saved = read<{ a?: string; s?: string }>(K.keys, {});
    const session = read<{ a?: string; s?: string }>(K.keys, {}, sessionStorage);
    setAnthropicKey(saved.a ?? session.a ?? "");
    setSerpKey(saved.s ?? session.s ?? "");
    setRemember(Boolean(saved.a || saved.s));
    setReady(true);

    if (localJobs.length === 0) {
      fetch("/api/jobs")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (Array.isArray(data?.jobs) && data.jobs.length > 0) {
            setJobs(data.jobs);
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => { if (ready) localStorage.setItem(K.jobs, JSON.stringify(jobs)); }, [jobs, ready]);
  useEffect(() => { if (ready) localStorage.setItem(K.form, JSON.stringify(form)); }, [form, ready]);
  useEffect(() => {
    if (!ready) return;
    const value = JSON.stringify({ a: anthropicKey, s: serpKey });
    if (remember) {
      localStorage.setItem(K.keys, value);
      sessionStorage.removeItem(K.keys);
    } else {
      localStorage.removeItem(K.keys);
      sessionStorage.setItem(K.keys, value);
    }
  }, [anthropicKey, serpKey, remember, ready]);

  function getKeyHeaders(): Record<string, string> {
    const trimmedKey = anthropicKey.trim();
    return trimmedKey
      ? trimmedKey.startsWith("sk-ant-")
        ? { "x-anthropic-key": trimmedKey }
        : { "x-gemini-key": trimmedKey }
      : {};
  }

  async function runSearch(overrideForm?: Form, overrideSummary?: string) {
    const f = overrideForm ?? form;
    const summary = overrideSummary ?? resumeSummary;
    setRunning(true);
    setError("");
    setMessage("");
    setLog([]);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getKeyHeaders(),
          ...(serpKey.trim() ? { "x-serpapi-key": serpKey.trim() } : {}),
        },
        body: JSON.stringify({
          titles: list(f.titles),
          skills: list(f.skills),
          yearsExperience: Number(f.yearsExperience) || 0,
          location: f.location,
          workMode: f.workMode,
          minScore: Number(f.minScore) || 70,
          model: f.model,
          ...(summary ? { resumeSummary: summary } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error("The search timed out. Try fewer job titles, or pick the faster model.");
      if (!res.ok) throw new Error(data.error ?? "Search failed");

      const seen = new Set(jobs.map((j) => normalizeUrl(j.url)));
      const fresh: Job[] = [];
      for (const j of data.jobs as Job[]) {
        const key = normalizeUrl(j.url);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push(j);
      }
      setJobs((prev) => [...prev, ...fresh]);
      setLog(data.log ?? []);
      setMessage(
        fresh.length > 0
          ? `Added ${fresh.length} new job${fresh.length === 1 ? "" : "s"}.`
          : "No new matches this time. Everything found was already saved or scored too low."
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRunning(false);
    }
  }

  async function download() {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobs }),
    });
    if (!res.ok) {
      setError("Could not create the Excel file.");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "jobs.xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function clearAll() {
    if (!confirm("Delete all saved jobs and keys from this browser?")) return;
    setJobs([]);
    setAnthropicKey("");
    setSerpKey("");
    setRemember(false);
    localStorage.removeItem(K.keys);
    sessionStorage.removeItem(K.keys);
    setMessage("");
    setLog([]);
  }

  const changeStatus = (url: string, status: string) =>
    setJobs((js) => js.map((j) => (j.url === url ? { ...j, status } : j)));

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...jobs]
      .filter((j) => statusFilter === "All" || j.status === statusFilter)
      .filter((j) => !q || `${j.title} ${j.company} ${j.location} ${j.source}`.toLowerCase().includes(q))
      .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded) || b.score - a.score);
  }, [jobs, query, statusFilter]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Job tracker</h1>
          <p className="sub">An agent searches the web for jobs that fit you and saves them to a sheet. {jobs.length} saved.</p>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={download} disabled={!jobs.length}>Download Excel</button>
          <button className="btn ghost" onClick={clearAll} disabled={!ready}>Clear my data</button>
        </div>
      </header>

      <section className="panel" aria-label="API keys">
        <div className="fields">
          <label>Gemini or Anthropic API key
            <input type="password" autoComplete="off" placeholder="Gemini key or sk-ant-..." value={anthropicKey}
              onChange={(e) => setAnthropicKey(e.target.value)} />
          </label>
          <label>SerpAPI key (optional, adds Google Jobs)
            <input type="password" autoComplete="off" value={serpKey} onChange={(e) => setSerpKey(e.target.value)} />
          </label>
        </div>
        <p className="note">
          Your keys are sent only to run your search and are never stored on the server. Leave blank if configured in .env.local.
        </p>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember my keys on this device (leave off on shared computers)
        </label>
      </section>

      <section className="panel" aria-label="Search settings">
        <div className="fields">
          <label>Job titles (up to 5, comma separated)<input value={form.titles} onChange={set("titles")} /></label>
          <label>Skills<input value={form.skills} onChange={set("skills")} /></label>
          <label>Location<input placeholder="City, country" value={form.location} onChange={set("location")} /></label>
          <label>Work mode
            <select value={form.workMode} onChange={set("workMode")}>
              <option value="any">Any</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-site</option>
            </select>
          </label>
          <label>Years of experience<input type="number" min="0" value={form.yearsExperience} onChange={set("yearsExperience")} /></label>
          <label>Minimum match %<input type="number" min="0" max="100" value={form.minScore} onChange={set("minScore")} /></label>
          <label>Model
            <select value={form.model} onChange={set("model")}>
              <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite (fast, default)</option>
              <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
              <option value="claude-sonnet-5-5">Sonnet 5.5 (Anthropic)</option>
              <option value="claude-haiku-5-5">Haiku 5.5 (Anthropic)</option>
            </select>
          </label>
          <label>Upload resume (.pdf, .docx, .txt, .md)
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md"
              disabled={parsingResume || running || !ready}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setParsingResume(true);
                setError("");
                setMessage("Reading resume…");
                try {
                  const fd = new FormData();
                  fd.append("file", file);
                  fd.append("model", form.model);
                  const res = await fetch("/api/resume", {
                    method: "POST",
                    headers: getKeyHeaders(),
                    body: fd,
                  });
                  const data = await res.json().catch(() => null);
                  if (!res.ok || !data?.profile) throw new Error(data?.error ?? "Could not read resume.");
                  const p = data.profile;
                  const nextForm: Form = {
                    ...form,
                    titles: Array.isArray(p.titles) && p.titles.length ? p.titles.join(", ") : form.titles,
                    skills: Array.isArray(p.skills) && p.skills.length ? p.skills.join(", ") : form.skills,
                    yearsExperience: String(p.yearsExperience ?? form.yearsExperience),
                    location: p.location || form.location,
                    workMode: p.workMode || form.workMode,
                  };
                  setForm(nextForm);
                  setResumeName(file.name);
                  setResumeSummary(p.resumeSummary ?? "");
                  setParsingResume(false);
                  await runSearch(nextForm, p.resumeSummary ?? "");
                } catch (err: any) {
                  setError(err?.message ?? "Could not read resume.");
                  setMessage("");
                  setParsingResume(false);
                }
              }}
            />
          </label>
        </div>
        {resumeName && (
          <p className="note">
            Loaded resume: <strong>{resumeName}</strong>{resumeSummary ? ` — ${resumeSummary}` : ""}
          </p>
        )}
        <div className="runrow">
          <button className="btn" onClick={() => runSearch()} disabled={running || parsingResume || !ready}>
            {parsingResume ? "Reading resume…" : running ? "Searching the web…" : "Find new jobs"}
          </button>
          {running && <span className="hint">This takes 30 to 90 seconds.</span>}
          {message && <span className="ok" role="status">{message}</span>}
          {error && <span className="err" role="alert">{error}</span>}
        </div>
        {log.length > 0 && (
          <details className="log">
            <summary>What the agent did ({log.length} steps)</summary>
            <ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </details>
        )}
      </section>

      <section className="tools">
        <input
          className="search"
          placeholder="Filter by title, company, location or source"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter jobs"
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
          <option>All</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </section>

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Added</th><th>Title</th><th>Company</th><th>Where</th>
              <th>Match</th><th>Source</th><th>Why it fits</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((j) => (
              <tr key={j.url}>
                <td className="nowrap">{j.dateAdded}</td>
                <td className="title">{j.title}</td>
                <td>{j.company}</td>
                <td>{[j.mode, j.location].filter(Boolean).join(", ")}</td>
                <td className="score">
                  <span>{j.score}</span>
                  <i style={{ width: `${Math.max(0, Math.min(100, j.score))}%` }} />
                </td>
                <td>{j.source}</td>
                <td className="reason">{j.reason}</td>
                <td>
                  <select
                    className={`status s-${j.status.toLowerCase()}`}
                    value={j.status}
                    onChange={(e) => changeStatus(j.url, e.target.value)}
                    aria-label={`Status for ${j.title} at ${j.company}`}
                  >
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </td>
                <td><a href={j.url} target="_blank" rel="noopener noreferrer">Open</a></td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={9} className="empty">
                  {jobs.length === 0
                    ? "No jobs yet. Add your Anthropic key, check your search settings, then select Find new jobs."
                    : "No jobs match this filter."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
