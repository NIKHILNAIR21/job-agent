import { runAgent } from "@/lib/agent";
import type { Profile, WorkMode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MODES: WorkMode[] = ["remote", "hybrid", "onsite", "any"];
const MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "claude-sonnet-5-5", "claude-haiku-5-5"];

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const cleanList = (v: unknown, n: number, max: number) =>
  (Array.isArray(v) ? v : []).map((x) => clean(x, max)).filter(Boolean).slice(0, n);
const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

// The visitor's own keys arrive in headers, are used for this one request, and are never stored or logged.
export async function POST(req: Request) {
  const headerGeminiKey = req.headers.get("x-gemini-key")?.trim() ?? "";
  const headerAnthropicKey = req.headers.get("x-anthropic-key")?.trim() ?? "";
  const apiKey = headerAnthropicKey || headerGeminiKey || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY || "";

  if (!apiKey) {
    return Response.json({ error: "Add a Gemini or Anthropic API key first." }, { status: 400 });
  }
  const serpApiKey = req.headers.get("x-serpapi-key")?.trim() || undefined;

  try {
    const body = await req.json().catch(() => ({}));
    const profile: Profile = {
      titles: cleanList(body.titles, 5, 80),
      skills: cleanList(body.skills, 10, 40),
      yearsExperience: clamp(body.yearsExperience, 0, 50, 0),
      location: clean(body.location, 80),
      workMode: MODES.includes(body.workMode) ? body.workMode : "any",
      minScore: clamp(body.minScore, 0, 100, 70),
      ...(clean(body.resumeSummary, 1500) ? { resumeSummary: clean(body.resumeSummary, 1500) } : {}),
    };
    if (profile.titles.length === 0) {
      return Response.json({ error: "Add at least one job title." }, { status: 400 });
    }
    const defaultModel = apiKey.startsWith("sk-ant-") ? "claude-sonnet-5-5" : "gemini-3.5-flash-lite";
    const model = MODELS.includes(body.model) ? body.model : defaultModel;

    const { jobs, log, summary } = await runAgent(profile, {
      apiKey,
      serpApiKey,
      model,
      webSearchMax: 3,
      maxTurns: 8,
    });
    return Response.json({ jobs, log, summary });
  } catch (e: any) {
    if (e?.status === 401 || e?.status === 403) {
      return Response.json({ error: "The API provider rejected this key. Check it and try again." }, { status: 401 });
    }
    if (e?.status === 429) {
      return Response.json({ error: "Rate limit or quota reached on your account. Wait a minute and retry." }, { status: 429 });
    }
    if (e?.status === 400 && /credit/i.test(e?.message ?? "")) {
      return Response.json({ error: "Your account is out of credits." }, { status: 402 });
    }
    return Response.json({ error: e?.message || "The search failed. Please try again." }, { status: 500 });
  }
}
