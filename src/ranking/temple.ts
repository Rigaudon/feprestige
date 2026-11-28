// Server-only TempleOSRS reader for the rank calculator. Same endpoints and
// field choices as feprestigebot (services/temple.py + temple_parser.py) so the
// calculator shows the numbers the bot will score:
//
// - player_stats.php — EHP/EHB from the player's *primary* rate set (Temple
//   picks ironman/UIM/main rates by game mode), skill levels.
// - collection-log/player_collection_log.php — items for just the categories
//   the config needs, total slots, EHC. Requires the TempleOSRS RuneLite plugin
//   with collection log sync.
// - collection-log/categories.php — full item list per category, needed to
//   tell whether a green log is complete. Game data; cached for a day.
//
// Temple answers errors with HTTP 200 and `{ error: { Code, Message } }`.

import type { PlayerData } from "./types";

const TEMPLE_BASE = "https://templeosrs.com/api";
const USER_AGENT = "FE Prestige clan site (github.com/feprestige)";
export const TEMPLE_TAG = "temple";

const SKILLS = [
  "Attack", "Defence", "Strength", "Hitpoints", "Ranged", "Prayer", "Magic",
  "Cooking", "Woodcutting", "Fletching", "Fishing", "Firemaking", "Crafting",
  "Smithing", "Mining", "Herblore", "Agility", "Thieving", "Slayer", "Farming",
  "Runecraft", "Hunter", "Construction", "Sailing",
];

export class TempleError extends Error {
  constructor(
    message: string,
    /** True when the player simply isn't on Temple / hasn't synced. */
    readonly notFound = false,
  ) {
    super(message);
  }
}

/** Same rule as the bot: letters, digits, spaces, hyphens; 1–12 chars. */
export function normalizeRsn(rsn: string): string | null {
  const clean = rsn.replace(/_/g, " ").trim().split(/\s+/).join(" ");
  return /^[A-Za-z0-9 -]{1,12}$/.test(clean) ? clean : null;
}

async function templeGet<T>(
  path: string,
  params: Record<string, string>,
  revalidate: number,
): Promise<T> {
  // encodeURIComponent, not URLSearchParams: names with spaces go out as %20
  // rather than "+", the unambiguous form for any proxy/WAF in front of Temple.
  const qs = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const url = `${TEMPLE_BASE}/${path}${qs ? `?${qs}` : ""}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    next: { tags: [TEMPLE_TAG], revalidate },
  });
  // Read as text first: Temple sits behind Cloudflare, whose block/challenge
  // and error pages are HTML (sometimes with a 200). Parsing those as JSON
  // used to surface "Unexpected token '<'" to visitors.
  const text = await res.text();
  let body: { error?: { Code?: number; Message?: string } } & T;
  try {
    body = JSON.parse(text);
  } catch {
    console.error(
      `[temple] ${path} returned non-JSON (HTTP ${res.status}):`,
      text.slice(0, 300),
    );
    throw new TempleError(
      `TempleOSRS sent an unexpected response (HTTP ${res.status})`,
    );
  }
  if (!res.ok && !body.error) {
    throw new TempleError(`TempleOSRS responded ${res.status}`);
  }
  if (body.error) {
    // 402 is Temple's "not found / not synced" code.
    throw new TempleError(body.error.Message ?? "TempleOSRS error", body.error.Code === 402);
  }
  return body;
}

// Player data changes when the player's Temple profile updates, which is at
// most every few minutes; a short cache shields Temple from repeat lookups.
const PLAYER_REVALIDATE = 600;
const CATALOG_REVALIDATE = 86_400;

interface StatsResponse {
  data: {
    info: {
      "Game mode": number;
      Primary_ehp: string;
      Primary_ehb: string;
      player_name_with_capitalization?: string;
      Username: string;
    };
    date: string;
    Overall_level: number;
    [field: string]: unknown;
  };
}

interface ClogResponse {
  data: {
    player_name_with_capitalization?: string;
    total_collections_finished: number;
    ehc: number;
    last_checked: string;
    items: Record<string, { id: number; count: number }[]>;
  };
}

type CatalogResponse = Record<string, Record<string, number[]>>;

/** Temple timestamps are "YYYY-MM-DD HH:MM:SS" in UTC. */
const toIso = (s: string | undefined) => (s ? `${s.replace(" ", "T")}Z` : null);

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export async function lookupPlayer(
  rsn: string,
  categories: { items: string[]; greenLogs: string[] },
): Promise<PlayerData> {
  const [stats, clog, catalog] = await Promise.all([
    templeGet<StatsResponse>(
      "player_stats.php",
      { player: rsn, bosses: "1" }, // bosses=1 is what includes EHB
      PLAYER_REVALIDATE,
    ),
    categories.items.length
      ? templeGet<ClogResponse>(
          "collection-log/player_collection_log.php",
          { player: rsn, categories: categories.items.join(",") },
          PLAYER_REVALIDATE,
        ).catch((err: unknown) => err as Error)
      : null,
    categories.greenLogs.length
      ? templeGet<CatalogResponse>(
          "collection-log/categories.php",
          {},
          CATALOG_REVALIDATE,
        ).catch(() => null)
      : null,
  ]);

  const d = stats.data;
  const skills: Record<string, number> = {};
  for (const skill of SKILLS) {
    const level = num(d[`${skill}_level`]);
    if (level !== undefined) skills[skill] = level;
  }

  const metrics: PlayerData["metrics"] = {
    ehp: num(d[d.info.Primary_ehp]),
    ehb: num(d[d.info.Primary_ehb]),
    total_level: num(d.Overall_level),
  };

  let clogData: PlayerData["clog"] = null;
  let clogError: string | undefined;
  if (clog instanceof Error) {
    clogError = clog.message;
  } else if (clog) {
    metrics.collection_log_slots = num(clog.data.total_collections_finished);
    metrics.ehc = num(clog.data.ehc);
    clogData = {
      asOf: toIso(clog.data.last_checked),
      categories: Object.fromEntries(
        Object.entries(clog.data.items).map(([cat, items]) => [
          cat,
          Object.fromEntries(items.map((i) => [i.id, i.count])),
        ]),
      ),
    };
  }

  // Flatten { bosses: {cat: ids}, raids: {...}, ... } and keep only what the
  // green logs need, so the response stays small.
  const flat: Record<string, number[]> = {};
  if (catalog) {
    for (const group of Object.values(catalog)) {
      for (const [cat, ids] of Object.entries(group)) {
        if (categories.greenLogs.includes(cat)) flat[cat] = ids;
      }
    }
  }

  return {
    rsn: d.info.player_name_with_capitalization ?? d.info.Username ?? rsn,
    gameMode: d.info["Game mode"],
    metrics,
    skills,
    statsAsOf: toIso(d.date),
    clog: clogData,
    clogError,
    catalog: flat,
  };
}
