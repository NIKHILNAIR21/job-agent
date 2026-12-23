// Job sources the agent can call as tools.
// RemoteOK has a public JSON API. Google Jobs goes through SerpAPI and covers
// LinkedIn, Naukri, Wellfound, Indeed and company pages without scraping them.

const STOP_WORDS = new Set([
  "developer", "engineer", "senior", "junior", "software", "remote", "the", "and",
]);

function stripHtml(s: string = ""): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function searchRemoteOK(keyword: string): Promise<string> {
  const res = await fetch("https://remoteok.com/api", {
    headers: { "User-Agent": "job-agent (personal use)" },
  });
  if (!res.ok) return `RemoteOK error: HTTP ${res.status}`;

  const data: any[] = (await res.json()).slice(1); // first item is a legal notice
  const tokens = keyword
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t && !STOP_WORDS.has(t));

  const jobs = data
    .filter((j) => {
      const hay = `${j.position} ${(j.tags ?? []).join(" ")}`.toLowerCase();
      return tokens.length === 0 || tokens.some((t) => hay.includes(t));
    })
    .slice(0, 15)
    .map((j) => ({
      title: j.position,
      company: j.company,
      location: j.location || "Remote",
      mode: "remote",
      url: j.url,
      posted: j.date,
      description: stripHtml(j.description).slice(0, 400),
      source: "RemoteOK",
    }));

  return JSON.stringify(jobs.length ? jobs : "No RemoteOK results");
}

export async function searchGoogleJobs(query: string, location?: string, apiKey?: string): Promise<string> {
  const key = apiKey || process.env.SERPAPI_KEY;
  if (!key) return "Google Jobs is not configured (no SerpAPI key). Use web_search instead.";

  const u = new URL("https://serpapi.com/search.json");
  u.search = new URLSearchParams({
    engine: "google_jobs",
    q: query,
    hl: "en",
    ...(location ? { location } : {}),
    api_key: key,
  }).toString();

  const res = await fetch(u);
  if (!res.ok) return `Google Jobs error: HTTP ${res.status}`;
  const data: any = await res.json();

  const jobs = (data.jobs_results ?? []).slice(0, 15).map((j: any) => ({
    title: j.title,
    company: j.company_name,
    location: j.location,
    remote: j.detected_extensions?.work_from_home ?? false,
    url: j.apply_options?.[0]?.link ?? j.share_link,
    posted: j.detected_extensions?.posted_at,
    description: stripHtml(j.description).slice(0, 400),
    source: j.via?.replace(/^via\s+/i, "") ?? "Google Jobs",
  }));

  return JSON.stringify(jobs.length ? jobs : "No Google Jobs results");
}

export async function searchWeb(query: string): Promise<string> {
  const u = new URL("https://html.duckduckgo.com/html/");
  u.search = new URLSearchParams({ q: query }).toString();
  const res = await fetch(u, {
    headers: {
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
  });
  if (!res.ok) return `Web search error: HTTP ${res.status}`;
  const html = await res.text();
  const results: Array<{ title: string; url: string; snippet: string }> = [];
  const blockRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) && results.length < 10) {
    let url = m[1] ?? "";
    const uddg = url.match(/[?&]uddg=([^&]+)/);
    if (uddg) url = decodeURIComponent(uddg[1]);
    if (!/^https?:\/\//.test(url)) continue;
    results.push({
      title: stripHtml(m[2] ?? ""),
      url,
      snippet: stripHtml(m[3] ?? "").slice(0, 300),
    });
  }
  return JSON.stringify(results.length ? results : "No web search results");
}

