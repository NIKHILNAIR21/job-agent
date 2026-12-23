import type { Job } from "./types";

/** Sends new jobs to Telegram. Does nothing if the env vars are not set. */
export async function notifyTelegram(jobs: Job[]): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat || jobs.length === 0) return;

  const top = [...jobs].sort((a, b) => b.score - a.score).slice(0, 10);
  const lines = top.map((j) => `${j.score}% ${j.title} at ${j.company} (${j.mode || j.location})\n${j.url}`);
  const text = `${jobs.length} new job${jobs.length === 1 ? "" : "s"} found:\n\n${lines.join("\n\n")}`;

  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  });
}
