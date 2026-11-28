// Types for the shared ranking configuration (see ranking-config.schema.json —
// the schema is the contract; these mirror it) and for the player data the
// lookup route hands to the browser.

export interface RankDef {
  key: string;
  name: string;
  min_points: number;
  requires_any_of?: string[];
  icon_item_id?: number;
  icon_url?: string;
}

export interface PointSourceDef {
  key: string;
  name: string;
  metric: string;
  strategy: string;
  params: Record<string, unknown>;
  enabled?: boolean;
}

export interface CategoryDef {
  key: string;
  name: string;
  /**
   * Optional display sub-headings, in order. When present, every achievement
   * in the category names one via `section`. Display-only: scoring ignores it.
   */
  sections?: { key: string; name: string }[];
}

export type Verification =
  | { type: "manual" }
  // One slot (item_id + temple_category), or a list of slots (`items`, possibly
  // across categories) that must ALL be obtained — or ANY one, with
  // `match: "any"`. `min_count` = obtained at least N times.
  | ({ type: "collection_item" } & (
      CollectionSlot | { items: CollectionSlot[]; match?: "all" | "any" }
    ))
  | { type: "green_log"; temple_category: string; excluded_item_ids?: number[] }
  | { type: "collection_milestone"; min_slots: number }
  | { type: "skill"; skills: "all" | string[]; min_level: number };

export interface CollectionSlot {
  item_id: number;
  temple_category: string;
  min_count?: number;
}

/** The slots a collection_item verification requires, single or list form. */
export function requiredSlots(
  v: Extract<Verification, { type: "collection_item" }>,
): CollectionSlot[] {
  return "items" in v ? v.items : [v];
}

export interface AchievementDef {
  key: string;
  name: string;
  category: string;
  /** Sub-heading within the category (one of its `sections`). Display-only. */
  section?: string;
  points: number;
  description?: string;
  enabled?: boolean;
  exclusive_group?: string;
  tier?: number;
  icon_item_id?: number;
  /** Image URL (e.g. OSRS Wiki); wins over icon_item_id. */
  icon_url?: string;
  verification: Verification;
}

/**
 * A minimum requirement to join (stats, key items). Pass/fail, worth no
 * points; uses the same verification types as achievements.
 */
export interface RequirementDef {
  key: string;
  name: string;
  description?: string;
  icon_item_id?: number;
  icon_url?: string;
  verification: Verification;
}

export interface RankingConfig {
  schema_version: 1;
  config_version: number;
  points_name?: string;
  points_abbr?: string;
  ranks: RankDef[];
  point_sources: PointSourceDef[];
  categories: CategoryDef[];
  achievements: AchievementDef[];
  requirements?: RequirementDef[];
}

/** Skill names as TempleOSRS spells them (`<Skill>_level` fields). */
export const SKILLS = [
  "Attack",
  "Defence",
  "Strength",
  "Hitpoints",
  "Ranged",
  "Prayer",
  "Magic",
  "Cooking",
  "Woodcutting",
  "Fletching",
  "Fishing",
  "Firemaking",
  "Crafting",
  "Smithing",
  "Mining",
  "Herblore",
  "Agility",
  "Thieving",
  "Slayer",
  "Farming",
  "Runecraft",
  "Hunter",
  "Construction",
  "Sailing",
] as const;

/** Metric keys the engine knows how to read off PlayerData. */
export const METRIC_KEYS = [
  "ehp",
  "ehb",
  "ehc",
  "total_level",
  "collection_log_slots",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** Normalised TempleOSRS data for one player, as returned by /api/rank/lookup. */
export interface PlayerData {
  rsn: string;
  /** Temple game mode: 0 main, 1 ironman, 2 ultimate, 3 hardcore. */
  gameMode: number;
  metrics: Partial<Record<MetricKey, number>>;
  /** Skill name -> level. Empty when stats are unavailable. */
  skills: Record<string, number>;
  statsAsOf: string | null;
  /** Collection log per Temple category (item id -> count obtained), or null if not synced. */
  clog: {
    categories: Record<string, Record<string, number>>;
    asOf: string | null;
  } | null;
  /** Why `clog` is null, when Temple told us. */
  clogError?: string;
  /** Full item list of each category a green log needs. */
  catalog: Record<string, number[]>;
}
