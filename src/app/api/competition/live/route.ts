import { type NextRequest, NextResponse } from "next/server";

import { liveBoard } from "@/discord/events/competition/public";
import { competitionById } from "@/discord/events/registry";

// Public, read-only: GET /api/competition/live?event=<id> → team points and
// the bounty active right now (never a future one). Polled by /events/<slug>.
// Computed per request (route handlers aren't cached): one R2 read, the seeded
// bounty schedule (needs the runtime secret) and a cached Discord role lookup.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("event");
  const c = id ? competitionById(id) : undefined;
  if (!c) return NextResponse.json({ message: "No such competition." }, { status: 404 });

  try {
    return NextResponse.json(await liveBoard(c), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[competition live]", c.id, err);
    return NextResponse.json({ message: "Couldn't load the scores. Try again in a minute." }, { status: 502 });
  }
}
