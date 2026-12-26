import { type NextRequest, NextResponse } from "next/server";

import { launchBoard, refreshBoard } from "@/discord/events/competition/board";
import { bountyAt, bountyKeys, describeBounty, scheduleFor } from "@/discord/events/competition/bounty";
import { codeOverrideVar, secretCode } from "@/discord/events/competition/code";
import { readState } from "@/discord/events/competition/state";
import { competitionById } from "@/discord/events/registry";

// Admin actions for team drop competitions (src/discord/events/competition/).
//
//   POST /api/discord/competitions?event=<id>&action=launch
//        Post the board (time range + countdown, current bounty, scores, Submit
//        button). Re-running edits the saved board instead of posting again
//        (re-posts only if it was deleted).
//   POST /api/discord/competitions?event=<id>&action=launch&messageId=<id>
//        Adopt an existing bot message in the board channel as the board.
//   POST /api/discord/competitions?event=<id>&action=refresh
//        Re-render the board + return scores.
//   POST /api/discord/competitions?event=<id>&action=bounties[&at=<ISO|ms>]
//        The bounty schedule: every slot (past AND future — that's why it's
//        secret-gated), or just the slot active at `at`.
//   POST /api/discord/competitions?event=<id>&action=code
//        The secret code the bot posts at the start (secret-gated for the same
//        reason), whether it's overridden, and when it was posted. Works even
//        if `secretCode` is off.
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
  const c = competitionById(q.get("event") ?? "");
  if (!c) return NextResponse.json({ message: "Unknown event" }, { status: 404 });

  try {
    switch (q.get("action")) {
      case "launch":
        return NextResponse.json(await launchBoard(c, { messageId: q.get("messageId") ?? undefined }));
      case "refresh":
        return NextResponse.json(await refreshBoard(c));
      case "bounties": {
        const schedule = await scheduleFor(c);
        const row = (s: (typeof schedule)[number]) => ({
          n: s.n,
          from: new Date(s.from).toISOString(),
          to: new Date(s.to).toISOString(),
          bounty: describeBounty(s),
          keys: bountyKeys(s),
        });
        const atParam = q.get("at");
        if (atParam) {
          const at = /^\d+$/.test(atParam) ? Number(atParam) : Date.parse(atParam);
          const slot = bountyAt(c, schedule, at);
          return NextResponse.json({ at: new Date(at).toISOString(), slot: slot ? row(slot) : null });
        }
        return NextResponse.json({ count: schedule.length, slots: schedule.map(row) });
      }
      case "code": {
        const posted = (await readState(c.id)).codeAnnouncedAt;
        return NextResponse.json({
          code: await secretCode(c),
          enabled: Boolean(c.secretCode),
          overrideVar: codeOverrideVar(c),
          overridden: Boolean(process.env[codeOverrideVar(c)]?.trim()),
          postedAt: posted ? new Date(posted).toISOString() : null,
        });
      }
    }
    return NextResponse.json({ message: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[competitions] admin action failed", err);
    return NextResponse.json({ message: String(err) }, { status: 500 });
  }
}
