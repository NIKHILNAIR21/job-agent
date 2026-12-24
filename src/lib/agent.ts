import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import type { Job, Profile } from "./types";
import { searchGoogleJobs, searchRemoteOK, searchWeb } from "./sources";

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_WEB_SEARCH_MAX = Number(process.env.WEB_SEARCH_MAX) || 4;

export interface AgentOptions {
  apiKey?: string; // Anthropic key (sk-ant-...) or Gemini key
  geminiApiKey?: string; // falls back to GEMINI_API_KEY
  serpApiKey?: string; // falls back to SERPAPI_KEY
  model?: string;
  webSearchMax?: number;
  maxTurns?: number; // hard cap so a run can never loop forever
}

const SAVE_JOBS_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          company: { type: "string" },
          location: { type: "string" },
          mode: { type: "string", description: "remote, hybrid or onsite" },
          score: { type: "number", description: "0-100 match against the profile" },
          source: { type: "string" },
          reason: { type: "string", description: "One line on why it fits" },
          url: { type: "string", description: "Direct link to the posting" },
        },
        required: ["title", "company", "url", "score"],
      },
    },
  },
  required: ["rows"],
};

const SHARED_FUNCTION_DEFS = [
  {
    name: "search_remoteok",
    description: "Search RemoteOK for remote jobs matching a keyword such as 'react' or 'next.js'.",
    parameters: {
      type: "object",
      properties: { keyword: { type: "string" } },
      required: ["keyword"],
    },
  },
  {
    name: "search_google_jobs",
    description:
      "Search Google Jobs, which aggregates LinkedIn, Naukri, Wellfound, Indeed and company career pages. Returns direct apply links.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "e.g. 'React developer Mumbai'" },
        location: { type: "string", description: "e.g. 'Mumbai, India'" },
      },
      required: ["query"],
    },
  },
  {
    name: "save_jobs",
    description: "Save jobs that fit the profile. Call this once or twice with all matches.",
    parameters: SAVE_JOBS_SCHEMA,
  },
];

const buildAnthropicTools = (webSearchMax: number): any[] => [
  { type: "web_search_20250305", name: "web_search", max_uses: webSearchMax },
  ...SHARED_FUNCTION_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  })),
];

const buildGeminiTools = (): any[] => [
  {
    type: "function",
    name: "web_search",
    description: "Search the web for job postings on company career pages, Wellfound, LinkedIn, Naukri, etc.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "Search query, e.g. 'React developer Mumbai jobs'" } },
      required: ["query"],
    },
  },
  ...SHARED_FUNCTION_DEFS.map((t) => ({
    type: "function",
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  })),
];

function buildSystem(p: Profile): string {
  return `You are a job search agent working for one candidate. Today is ${new Date().toDateString()}.

Candidate profile:
- Target roles: ${p.titles.join(", ")}
- Skills: ${p.skills.join(", ")}
- Experience: ${p.yearsExperience} years
- Location: ${p.location}
- Work mode wanted: ${p.workMode}${p.resumeSummary ? `\n- Resume summary: ${p.resumeSummary}` : ""}

How to work:
1. Search several sources with varied queries: search_google_jobs for the candidate's location, search_remoteok for remote roles (skip it if work mode is onsite), and web_search for company career pages and Wellfound.
2. Keep only jobs that match the location and work mode and are within about 2 years of the candidate's experience level.
3. Score each job 0-100 against the profile and write a one-line reason.
4. Call save_jobs with every job scoring ${p.minScore} or higher. Use the direct posting URL.
5. Never invent a job, company or URL. If you find nothing good, save nothing and say so.
Finish with a one-sentence summary.`;
}

export interface AgentResult {
  jobs: Job[];
  log: string[];
  summary: string;
}

export async function runAgent(profile: Profile, opts: AgentOptions = {}): Promise<AgentResult> {
  const envModel = process.env.MODEL;
  const maxTurns = opts.maxTurns ?? 12;
  const webSearchMax = opts.webSearchMax ?? DEFAULT_WEB_SEARCH_MAX;
  const system = buildSystem(profile);
  const found = new Map<string, Job>();
  const log: string[] = [];
  let summary = "";
  let webSearchUses = 0;
  const today = new Date().toISOString().slice(0, 10);

  async function runTool(name: string, input: any): Promise<string> {
    try {
      if (name === "web_search") {
        if (webSearchUses >= webSearchMax) {
          return "Web search limit reached for this run. Use results already gathered or save_jobs.";
        }
        webSearchUses++;
        log.push(`Web search: ${input.query}`);
        return await searchWeb(input.query);
      }
      if (name === "search_remoteok") {
        log.push(`RemoteOK: ${input.keyword}`);
        return await searchRemoteOK(input.keyword);
      }
      if (name === "search_google_jobs") {
        log.push(`Google Jobs: ${input.query}`);
        return await searchGoogleJobs(input.query, input.location, opts.serpApiKey);
      }
      if (name === "save_jobs") {
        let n = 0;
        for (const r of input.rows ?? []) {
          if (!/^https?:\/\//.test(r.url ?? "")) continue;
          if ((Number(r.score) || 0) < profile.minScore) continue;
          if (found.has(r.url)) continue;
          found.set(r.url, {
            dateAdded: today,
            title: r.title ?? "",
            company: r.company ?? "",
            location: r.location ?? "",
            mode: String(r.mode ?? "").toLowerCase(),
            score: Math.round(Number(r.score) || 0),
            source: r.source ?? "",
            reason: r.reason ?? "",
            url: r.url,
            status: "New",
          });
          n++;
        }
        log.push(`Matched ${n} job${n === 1 ? "" : "s"}`);
        return `Saved ${n} jobs`;
      }
      return `Unknown tool: ${name}`;
    } catch (e: any) {
      return `Tool error: ${e?.message ?? e}`;
    }
  }

  const useAnthropic =
    opts.apiKey?.startsWith("sk-ant-") ||
    opts.model?.startsWith("claude-") ||
    (!opts.geminiApiKey && !opts.apiKey && !process.env.GEMINI_API_KEY && Boolean(process.env.ANTHROPIC_API_KEY));

  if (useAnthropic) {
    const client = new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : undefined);
    const model = opts.model || (envModel?.startsWith("claude-") ? envModel : DEFAULT_ANTHROPIC_MODEL);
    const tools = buildAnthropicTools(webSearchMax);
    const messages: any[] = [{ role: "user", content: "Run a job search now." }];

    for (let turn = 0; turn < maxTurns; turn++) {
      const res = (await client.messages.create({
        model,
        max_tokens: 4096,
        system,
        tools,
        messages,
      } as any)) as Anthropic.Message;

      messages.push({ role: "assistant", content: res.content });

      for (const b of res.content as any[]) {
        if (b.type === "server_tool_use" && b.name === "web_search") {
          log.push(`Web search: ${b.input?.query ?? ""}`);
        }
        if (b.type === "text") summary = b.text;
      }

      if (res.stop_reason === "pause_turn") continue; // server tool still working, resume
      if (res.stop_reason !== "tool_use") break;

      const results: any[] = [];
      for (const b of res.content as any[]) {
        if (b.type !== "tool_use") continue;
        results.push({
          type: "tool_result",
          tool_use_id: b.id,
          content: await runTool(b.name, b.input),
        });
      }
      messages.push({ role: "user", content: results });
    }

    return { jobs: [...found.values()], log, summary };
  }

  // Gemini via @google/genai Interactions API
  const geminiKey =
    opts.geminiApiKey ||
    (opts.apiKey && !opts.apiKey.startsWith("sk-ant-") ? opts.apiKey : undefined) ||
    process.env.GEMINI_API_KEY;
  const ai = new GoogleGenAI(geminiKey ? { apiKey: geminiKey } : {});
  let model = opts.model || (envModel && !envModel.startsWith("claude-") ? envModel : DEFAULT_GEMINI_MODEL);
  const tools = buildGeminiTools();

  let previousId: string | undefined;
  let nextInput: any = "Run a job search now.";

  for (let turn = 0; turn < maxTurns; turn++) {
    let res: any;
    try {
      res = await ai.interactions.create({
        model,
        ...(previousId ? { previous_interaction_id: previousId } : { system_instruction: system }),
        tools,
        input: nextInput,
      });
    } catch (e: any) {
      // Fallback to gemini-3.5-flash-lite if the selected model is temporarily overloaded (503) on the first turn.
      if (turn === 0 && model !== DEFAULT_GEMINI_MODEL && /503|high demand|overloaded/i.test(e?.message ?? "")) {
        log.push(`Model ${model} busy, falling back to ${DEFAULT_GEMINI_MODEL}`);
        model = DEFAULT_GEMINI_MODEL;
        res = await ai.interactions.create({
          model,
          system_instruction: system,
          tools,
          input: nextInput,
        });
      } else {
        throw e;
      }
    }

    previousId = res.id;
    if (res.output_text) summary = res.output_text;

    const calls = (res.steps ?? []).filter((s: any) => s.type === "function_call");
    if (res.status !== "requires_action" || calls.length === 0) break;

    const results: any[] = [];
    for (const c of calls) {
      results.push({
        type: "function_result",
        call_id: c.id,
        name: c.name,
        result: await runTool(c.name, c.arguments ?? {}),
      });
    }
    nextInput = results;
  }

  return { jobs: [...found.values()], log, summary };
}
