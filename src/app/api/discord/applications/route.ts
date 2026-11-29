import { type NextRequest, NextResponse } from "next/server";

import {
  postOrEditPanel,
  registerCommands,
  resyncArchives,
  syncClanMemberRole,
} from "@/discord/applications/interactions";

// Posts (or edits) the public "Apply" panel in the apply channel.
//
//   POST /api/discord/applications?action=panel                  (post a new one)
//   POST /api/discord/applications?action=panel&messageId=<id>   (edit in place)
//   ...&panel=ranking   (the ranking-system channel's "Request rank" panel)
//   POST /api/discord/applications?action=commands               (register /application)
//   POST /api/discord/applications?action=resync-archives[&dryRun=1]
//        (reset archived channels to their archive category's permissions)
//   POST /api/discord/applications?action=sync-clan-member[&dryRun=1]
//        (give the Clan Member role to everyone with a rank role; batched,
//         re-run until remaining is 0)
//   Authorization: Bearer <DISCORD_SYNC_SECRET>
export async function POST(req: NextRequest) {
  const secret = process.env.DISCORD_SYNC_SECRET;
  if (!secret) {
    return NextResponse.json(
      { message: "Not configured (DISCORD_SYNC_SECRET unset)" },
      { status: 503 },
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams;
  if (q.get("action") === "commands") {
    try {
      const commands = await registerCommands();
      return NextResponse.json({ registered: commands.map((c) => c.name) });
    } catch (err) {
      console.error("[applications] commands failed", err);
      return NextResponse.json({ message: String(err) }, { status: 500 });
    }
  }
  if (q.get("action") === "resync-archives") {
    try {
      return NextResponse.json(await resyncArchives(q.get("dryRun") === "1"));
    } catch (err) {
      console.error("[applications] resync failed", err);
      return NextResponse.json({ message: String(err) }, { status: 500 });
    }
  }
  if (q.get("action") === "sync-clan-member") {
    try {
      return NextResponse.json(await syncClanMemberRole(q.get("dryRun") === "1"));
    } catch (err) {
      console.error("[applications] clan member sync failed", err);
      return NextResponse.json({ message: String(err) }, { status: 500 });
    }
  }
  if (q.get("action") !== "panel") {
    return NextResponse.json({ message: "Unknown action" }, { status: 400 });
  }
  try {
    const msg = await postOrEditPanel(
      q.get("messageId") ?? undefined,
      q.get("panel") === "ranking" ? "ranking" : "apply",
    );
    return NextResponse.json({ messageId: msg.id, channelId: msg.channel_id });
  } catch (err) {
    console.error("[applications] panel failed", err);
    return NextResponse.json({ message: String(err) }, { status: 500 });
  }
}
