import { CursorGlow } from "@/components/CursorGlow";
import { Sidebar } from "@/components/Sidebar";
import { isDropsConfigured } from "@/discord/env";
import { eventNav } from "@/discord/events/competition/public";
import { sanityFetch } from "@/sanity/client";
import { navQuery, settingsQuery } from "@/sanity/queries";
import type { NavItem, Settings } from "@/sanity/types";

// Layout for the public site: fixed left sidebar + content, all driven by
// Sanity. The Studio at /admin lives in a separate route group and does not use
// this. (There is no footer — socials + CTA moved into the sidebar.)
export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [settings, navItems] = await Promise.all([
    sanityFetch<Settings | null>({ query: settingsQuery, fallback: null }),
    sanityFetch<NavItem[]>({ query: navQuery, fallback: [] }),
  ]);

  // Live clan-stat tabs, shown only when a group id is set and the owner hasn't
  // hidden them. These are code routes (not Sanity pages), so they're appended
  // to the Sanity-driven nav. Combat Achievements comes from the OSRS wiki
  // rather than WOM, but it walks the WOM group for its roster, so it's gated on
  // the same settings.
  const womEnabled =
    Boolean(settings?.womGroupId) && settings?.showWomTabs !== false;
  const womNav = womEnabled
    ? [
        { title: "Roster", href: "/roster" },
        { title: "Hiscores", href: "/hiscores" },
        { title: "Gains", href: "/gains" },
        { title: "Combat Achv", href: "/combat-achievements" },
      ]
    : [];

  // "Drop of the week" gallery — a code route (not a Sanity page), shown once
  // the image CDN base is set (a build-time value; see isDropsConfigured).
  // Appended after the WOM tabs.
  const dropsNav = isDropsConfigured
    ? [{ title: "Drops", href: "/drops" }]
    : [];

  // Rank calculator — a code route backed by TempleOSRS + src/ranking/config.json.
  const rankNav = [{ title: "Rank Calculator", href: "/rank-calculator" }];

  return (
    <div className="min-h-screen lg:pl-64">
      <CursorGlow />
      <Sidebar
        settings={settings}
        navItems={navItems}
        navGroups={[
          // Discord team competitions with a public page (`page` in
          // src/discord/events/registry.ts): live points, bounty, drop list.
          { title: "Events", items: eventNav() },
          { title: "Clan Stats", items: [...womNav, ...dropsNav, ...rankNav] },
        ]}
      />
      <main className="relative z-10 min-h-screen">{children}</main>
    </div>
  );
}
