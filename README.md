# Job Agent

An AI agent that searches the web for jobs that fit your profile and saves them to an Excel sheet.
It has a web dashboard and a scheduled mode that runs a few times a day.

Sources: Claude web search (company career pages, Wellfound), RemoteOK (public API), and Google Jobs
through SerpAPI, which surfaces LinkedIn, Naukri and Indeed listings. LinkedIn and Wellfound are not
scraped directly because that breaks their terms and gets accounts banned.

## Setup

```bash
npm install
cp .env.example .env.local     # then add your keys
```

1. `ANTHROPIC_API_KEY` (only needed for the scheduled mode; the dashboard asks each visitor for theirs) from https://console.anthropic.com (API credits are billed separately from a Claude subscription).
2. `SERPAPI_KEY` from https://serpapi.com (optional but recommended, has a free tier).
3. Edit `profile.json` with your real target roles, skills, years of experience, location and work mode.

## Use it

Dashboard:

```bash
npm run dev       # open http://localhost:3000
```

Paste your keys, select "Find new jobs", and change the Status of each job from the table. Download the sheet any time.

One-shot run from the terminal (what the scheduler uses):

```bash
npm run agent
```

## Share it with others (Vercel, free)

The dashboard is built to be shared. Visitors bring their own keys, so you pay nothing for their searches:

- Each visitor pastes their own Anthropic API key (and an optional SerpAPI key). Keys travel to the server only
  for the request, and are never stored or logged.
- Jobs, settings and statuses are saved in the visitor's own browser. Nothing is stored on your server.
- "Download Excel" builds the .xlsx from the jobs in their browser.

Deploy:

1. Push the project to GitHub.
2. Go to vercel.com, choose Add New Project, import the repo, and select Deploy. No environment variables are needed.
3. Share the URL Vercel gives you.

A search can take up to 90 seconds. Check Vercel's current function time limit for your plan, and if runs get cut
off, lower `webSearchMax` and `maxTurns` in `src/app/api/search/route.ts` or tell users to pick the Haiku model.

## Personal scheduled mode (GitHub Actions)

For your own automatic runs that save to `data/jobs.xlsx`:

1. Push this project to a **private** GitHub repo (the sheet is committed to it).
2. In the repo, go to Settings, Secrets and variables, Actions, and add `ANTHROPIC_API_KEY` and `SERPAPI_KEY`.
   Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` if you want phone alerts.
3. In Settings, Actions, General, set Workflow permissions to Read and write.
4. `.github/workflows/jobs.yml` runs at 8:00 and 20:00 IST. Edit the cron line to change this, or use the
   Run workflow button to test it. Each run commits the updated `data/jobs.xlsx`.

## Cost

About $0.20 to $0.30 per run on Sonnet 5.5 with 4 web searches, so two runs a day is roughly $12 to $18 a month.
To cut it, set `MODEL=claude-haiku-5-5`, lower `WEB_SEARCH_MAX`, or run once a day. Also set a monthly
spend limit in the Anthropic Console. Prices change, so check claude.com/pricing.

## Project layout

```
profile.json              your search profile
scripts/run.ts            one-shot runner for schedulers
src/lib/agent.ts          the agent loop and tool definitions
src/lib/sources.ts        RemoteOK and Google Jobs tools
src/lib/excel.ts          read, append (deduped by URL) and update the sheet
src/lib/notify.ts         optional Telegram alert
src/app/                  dashboard and API routes (search, export)
data/jobs.xlsx            created by the scheduled mode
```

## Notes

- Results can be stale or closed, so always open the posting before applying.
- Dedupe is by URL, so the same job on two sites may appear twice.
- The agent is capped at 12 turns per run (8 in the web app) and never writes a job without a real http link.
