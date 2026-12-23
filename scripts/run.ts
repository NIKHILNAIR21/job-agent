// One-shot run for schedulers (GitHub Actions, cron): search, save to Excel, notify, exit.
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { runAgent } from "../src/lib/agent";
import { appendJobs } from "../src/lib/excel";
import { notifyTelegram } from "../src/lib/notify";
import { loadProfile } from "../src/lib/profile";

async function main() {
  const profile = loadProfile();
  console.log(`Searching for: ${profile.titles.join(", ")} in ${profile.location} (${profile.workMode})`);

  const { jobs, log, summary } = await runAgent(profile);
  log.forEach((l) => console.log(` - ${l}`));

  const added = await appendJobs(jobs);
  console.log(`\n${summary}`);
  console.log(`Found ${jobs.length} matches, ${added.length} new, saved to data/jobs.xlsx`);

  await notifyTelegram(added);
}

main().catch((e) => {
  console.error("Run failed:", e?.message ?? e);
  process.exit(1);
});
