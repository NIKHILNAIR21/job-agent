import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import mammoth from "mammoth";
import { extractText } from "unpdf";
import type { WorkMode } from "./types";

export interface ParsedResume {
  titles: string[];
  skills: string[];
  yearsExperience: number;
  location: string;
  workMode: WorkMode;
  resumeSummary: string;
}

const MODES: WorkMode[] = ["remote", "hybrid", "onsite", "any"];

export async function extractResumeText(buffer: Buffer, filename: string): Promise<string> {
  const lower = filename.toLowerCase();
  let text = "";

  if (lower.endsWith(".pdf")) {
    const res = await extractText(new Uint8Array(buffer), { mergePages: true });
    text = Array.isArray(res.text) ? res.text.join("\n") : String(res.text ?? "");
  } else if (lower.endsWith(".docx")) {
    const res = await mammoth.extractRawText({ buffer });
    text = res.value ?? "";
  } else {
    text = buffer.toString("utf8");
  }

  return text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 12000);
}

const SYSTEM_PROMPT = `You extract a structured job-search profile from a candidate's resume.
Return ONLY valid JSON (no markdown fences, no commentary) with this exact shape:
{
  "titles": ["up to 5 realistic target job titles based on the resume"],
  "skills": ["up to 10 key technical skills from the resume"],
  "yearsExperience": 0,
  "location": "City, Country (or empty string if not mentioned)",
  "workMode": "remote | hybrid | onsite | any",
  "resumeSummary": "2-3 concise sentences summarizing the candidate's experience, strongest domains, and seniority"
}`;

function parseJsonResponse(raw: string): ParsedResume {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  const titles = Array.isArray(parsed.titles)
    ? parsed.titles.map((x: unknown) => String(x ?? "").trim()).filter(Boolean).slice(0, 5)
    : [];
  const skills = Array.isArray(parsed.skills)
    ? parsed.skills.map((x: unknown) => String(x ?? "").trim()).filter(Boolean).slice(0, 10)
    : [];
  const years = Number(parsed.yearsExperience);
  const mode = String(parsed.workMode ?? "any").toLowerCase() as WorkMode;

  return {
    titles: titles.length ? titles : ["Software Engineer"],
    skills,
    yearsExperience: Number.isFinite(years) && years >= 0 ? Math.min(50, Math.round(years)) : 0,
    location: String(parsed.location ?? "").trim().slice(0, 80),
    workMode: MODES.includes(mode) ? mode : "any",
    resumeSummary: String(parsed.resumeSummary ?? "").trim().slice(0, 1500),
  };
}

export async function parseResumeToProfile(
  resumeText: string,
  opts: { apiKey?: string; model?: string } = {}
): Promise<ParsedResume> {
  const apiKey = opts.apiKey || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY || "";
  const useAnthropic = apiKey.startsWith("sk-ant-") || opts.model?.startsWith("claude-");

  if (useAnthropic) {
    const client = new Anthropic(apiKey ? { apiKey } : undefined);
    const model = opts.model?.startsWith("claude-") ? opts.model : "claude-sonnet-5-5";
    const res = await client.messages.create({
      model,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `Resume:\n\n${resumeText}` }],
    });
    const text = res.content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("\n");
    return parseJsonResponse(text);
  }

  const ai = new GoogleGenAI(apiKey ? { apiKey } : {});
  const preferredModel =
    opts.model && !opts.model.startsWith("claude-") ? opts.model : "gemini-3.5-flash-lite";
  let res: any;
  try {
    res = await ai.interactions.create({
      model: preferredModel,
      system_instruction: SYSTEM_PROMPT,
      input: `Resume:\n\n${resumeText}`,
    });
  } catch (e: any) {
    if (preferredModel !== "gemini-3.5-flash-lite" && /503|high demand|overloaded/i.test(e?.message ?? "")) {
      res = await ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        system_instruction: SYSTEM_PROMPT,
        input: `Resume:\n\n${resumeText}`,
      });
    } else {
      throw e;
    }
  }

  return parseJsonResponse(res.output_text ?? "");
}
