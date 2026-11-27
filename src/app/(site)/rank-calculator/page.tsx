import type { Metadata } from "next";
import { Suspense } from "react";

import { RankCalculator } from "@/components/ranking/RankCalculator";
import { WomHeader } from "@/components/wom/WomHeader";

export const metadata: Metadata = {
  title: "Rank Calculator",
  description:
    "Look up your RSN to see which clan rank you'd start at, and tick off achievements to see what they're worth.",
};

// Static shell; the lookup runs client-side against /api/rank/lookup and the
// scoring happens in the browser (src/ranking/engine.ts). Point values, ranks
// and thresholds come from src/ranking/config.json.
export default function RankCalculatorPage() {
  return (
    <>
      <WomHeader
        eyebrow="Ranks"
        title="Rank Calculator"
        subtitle="Enter your RSN to pull your TempleOSRS stats and collection log, then tick off anything it can't see to find out where you'd start."
      />
      <div className="mx-auto max-w-6xl px-6 py-12 lg:px-10">
        <div
          role="note"
          className="mb-8 rounded-xl border border-accent-hot/50 bg-accent-hot/10 px-5 py-4 text-sm text-fg-muted"
        >
          <span className="font-display font-semibold uppercase tracking-wide text-accent-hot">
            Work in progress
          </span>{" "}
          — the new ranking system isn&apos;t final. Ranks, point values and
          achievements may change, and results here are estimates only, not your
          official clan rank.
        </div>
        {/* Suspense lets the page prerender; RankCalculator reads ?rsn=. */}
        <Suspense>
          <RankCalculator />
        </Suspense>
      </div>
    </>
  );
}
