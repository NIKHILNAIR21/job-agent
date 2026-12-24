import { extractResumeText, parseResumeToProfile } from "@/lib/resume";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const headerGeminiKey = req.headers.get("x-gemini-key")?.trim() ?? "";
  const headerAnthropicKey = req.headers.get("x-anthropic-key")?.trim() ?? "";
  const apiKey = headerAnthropicKey || headerGeminiKey || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY || "";

  if (!apiKey) {
    return Response.json({ error: "Add a Gemini or Anthropic API key first." }, { status: 400 });
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    const model = String(form.get("model") ?? "").trim() || undefined;

    if (!(file instanceof File)) {
      return Response.json({ error: "Please upload a resume file (.pdf, .docx, .txt, or .md)." }, { status: 400 });
    }
    if (file.size > 5 * 1024 * 1024) {
      return Response.json({ error: "Resume file is too large (max 5 MB)." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const text = await extractResumeText(buffer, file.name);
    if (text.length < 30) {
      return Response.json(
        { error: "Could not read enough text from that resume. Try a text-based PDF, DOCX, or TXT file." },
        { status: 400 }
      );
    }

    const profile = await parseResumeToProfile(text, { apiKey, model });
    return Response.json({ profile, charsRead: text.length });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not parse the resume." }, { status: 500 });
  }
}
