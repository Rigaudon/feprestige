import { after, type NextRequest, NextResponse } from "next/server";

import { GUILD_ID } from "@/discord/applications/config";
import {
  type Handled,
  handleInteraction,
  type Interaction,
} from "@/discord/applications/interactions";
import { verifyDiscordRequest } from "@/discord/applications/verify";
import { COMPETITION_COMMAND, handleCompetitionCommand } from "@/discord/events/competition/commands";
import { COMPETITION_PREFIX } from "@/discord/events/competition/common";
import { handleCompetitionInteraction } from "@/discord/events/competition/interactions";

// Discord "Interactions Endpoint URL" (set in the developer portal / via
// PATCH /applications/@me). Discord POSTs every button click and modal submit
// here, signed with the app's Ed25519 key; we answer within 3s and run slow
// follow-ups in after(). Unsigned/bad requests get a 401, which Discord checks
// for when the URL is registered.
/** Competition handlers assume a guild member in our server (applications checks the same). */
function handleCompetitionGuarded(
  i: Interaction,
  handler: (i: Interaction) => Promise<Handled>,
): Promise<Handled> {
  if (i.guild_id !== GUILD_ID || !i.member) {
    return Promise.resolve({
      response: {
        type: 4,
        data: { content: "Competitions only work inside the Fe Prestige server.", flags: 1 << 6 },
      },
    });
  }
  return handler(i);
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const ok = await verifyDiscordRequest(
    raw,
    req.headers.get("x-signature-ed25519"),
    req.headers.get("x-signature-timestamp"),
  );
  if (!ok) return new NextResponse("Bad request signature", { status: 401 });

  let interaction: Interaction;
  try {
    interaction = JSON.parse(raw) as Interaction;
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  try {
    // Team competitions own the "comp:" custom ids and /competition; everything
    // else is applications.
    const { response, background } =
      interaction.type === 2 && interaction.data?.name === COMPETITION_COMMAND
        ? await handleCompetitionGuarded(interaction, handleCompetitionCommand)
        : interaction.data?.custom_id?.startsWith(COMPETITION_PREFIX)
          ? await handleCompetitionGuarded(interaction, handleCompetitionInteraction)
          : await handleInteraction(interaction);
    if (background) after(background);
    return NextResponse.json(response);
  } catch (err) {
    console.error("[interactions] handler failed", err);
    return NextResponse.json({
      type: 4,
      data: {
        content: "Something went wrong. Please try again in a minute.",
        flags: 1 << 6,
      },
    });
  }
}
