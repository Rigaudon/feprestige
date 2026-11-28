import { after, type NextRequest, NextResponse } from "next/server";

import {
  handleInteraction,
  type Interaction,
} from "@/discord/applications/interactions";
import { verifyDiscordRequest } from "@/discord/applications/verify";

// Discord "Interactions Endpoint URL" (set in the developer portal / via
// PATCH /applications/@me). Discord POSTs every button click and modal submit
// here, signed with the app's Ed25519 key; we answer within 3s and run slow
// follow-ups in after(). Unsigned/bad requests get a 401, which Discord checks
// for when the URL is registered.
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
    const { response, background } = await handleInteraction(interaction);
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
