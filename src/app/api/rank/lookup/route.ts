import { type NextRequest, NextResponse } from "next/server";

import { rankingConfig, templeCategories } from "@/ranking/config";
import { lookupPlayer, normalizeRsn, TempleError } from "@/ranking/temple";

// Public lookup for the rank calculator: GET /api/rank/lookup?rsn=<name>.
// Fetches the player's TempleOSRS data server-side (cached ~10 min per player
// in the Data Cache) and returns it normalised; the browser does the scoring so
// ticking boxes never round-trips. No secret — it only proxies public data.
export async function GET(req: NextRequest) {
  const rsn = normalizeRsn(req.nextUrl.searchParams.get("rsn") ?? "");
  if (!rsn) {
    return NextResponse.json(
      { message: "Enter a valid RuneScape name (up to 12 letters, numbers, spaces or hyphens)." },
      { status: 400 },
    );
  }

  try {
    const player = await lookupPlayer(rsn, templeCategories(rankingConfig));
    return NextResponse.json(player);
  } catch (err) {
    if (err instanceof TempleError && err.notFound) {
      return NextResponse.json(
        { message: `${rsn} isn't on TempleOSRS yet. Add them at templeosrs.com, then try again.` },
        { status: 404 },
      );
    }
    console.error("[rank lookup]", rsn, err);
    return NextResponse.json(
      { message: "Couldn't reach TempleOSRS. Try again in a minute." },
      { status: 502 },
    );
  }
}
