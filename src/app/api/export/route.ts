import { buildWorkbook } from "@/lib/excel";
import type { Job } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { jobs } = (await req.json().catch(() => ({ jobs: [] }))) as { jobs: Job[] };
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return Response.json({ error: "No jobs to export." }, { status: 400 });
  }
  const buf = await buildWorkbook(jobs.slice(0, 2000));
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="jobs.xlsx"',
    },
  });
}
