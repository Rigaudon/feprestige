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
        {/* Suspense lets the page prerender; RankCalculator reads ?rsn=. */}
        <Suspense>
          <RankCalculator />
        </Suspense>
      </div>
    </>
  );
}
