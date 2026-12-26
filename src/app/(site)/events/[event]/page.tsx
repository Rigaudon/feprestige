import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionLive } from "@/components/competition/CompetitionLive";
import { WomHeader } from "@/components/wom/WomHeader";
import {
  competitionBySlug,
  competitionInfo,
  competitionsWithPages,
} from "@/discord/events/competition/public";

// /events/<slug>: a Discord team competition's public page — one per
// competition with `page` set in src/discord/events/registry.ts.
//
// Static: the header and drop list are config only (no secret), so every page
// is prerendered at build. Scores and the current bounty are runtime-only (the
// bounty schedule is keyed with a worker secret), so <CompetitionLive> polls
// /api/competition/live for them in the browser.

export const dynamicParams = false; // unknown slugs 404

export function generateStaticParams() {
  return competitionsWithPages().map((c) => ({ event: c.page!.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ event: string }>;
}): Promise<Metadata> {
  const c = competitionBySlug((await params).event);
  return c
    ? {
        title: c.title,
        description: `Live team points, the current bounty and every drop's point value for ${c.title}.`,
      }
    : {};
}

export default async function EventPage({ params }: { params: Promise<{ event: string }> }) {
  const c = competitionBySlug((await params).event);
  if (!c) notFound();

  return (
    <>
      <WomHeader
        eyebrow="Clan event"
        title={c.title}
        subtitle="Live team points, the current bounty and what every drop is worth. Submit drops from the board in our Discord."
      />
      <CompetitionLive info={competitionInfo(c)} teamCount={c.teams.length} />
    </>
  );
}
