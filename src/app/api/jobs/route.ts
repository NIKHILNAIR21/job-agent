import { readJobs } from "@/lib/excel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const jobs = await readJobs();
    return Response.json({ jobs });
  } catch {
    return Response.json({ jobs: [] });
  }
}
