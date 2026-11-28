// Pure scoring engine: (config, player data, manual claims) -> points + rank.
// No I/O, so it runs in the browser and recomputes instantly as boxes are
// ticked. Mirrors feprestigebot's ScoringEngine and achievement evaluators:
//
//   total = Σ strategy(source)(metric(source)) + Σ counted achievement points
//
// where only the highest-tier earned achievement in an exclusive group counts.
// Nothing here names a specific source, achievement or rank — all of that is
// data in config.json.

import {
  requiredSlots,
  type AchievementDef,
  MetricKey,
  PlayerData,
  PointSourceDef,
  RankDef,
  RankingConfig,
  RequirementDef,
  Verification,
} from "./types";

// ── Strategies: how a metric value becomes points ─────────────────────────────

interface Strategy {
  /** Returns an error message for bad params, or null. */
  validate(params: Record<string, unknown>): string | null;
  points(value: number, params: Record<string, unknown>): number;
}

const isDecimalString = (v: unknown) =>
  typeof v === "string" && /^\d+(\.\d+)?$/.test(v);

export const STRATEGIES: Record<string, Strategy> = {
  // value × multiplier, optionally capped at `cap` points.
  linear: {
    validate(params) {
      if (!isDecimalString(params.multiplier)) {
        return 'linear needs params.multiplier as a decimal string, e.g. "1.5"';
      }
      if (params.cap !== undefined && !isDecimalString(params.cap)) {
        return "linear params.cap must be a decimal string";
      }
      return null;
    },
    points(value, params) {
      const raw = value * Number(params.multiplier);
      return params.cap === undefined ? raw : Math.min(raw, Number(params.cap));
    },
  },
};

// ── Achievement detection ────────────────────────────────────────────────────

/**
 * Whether the player's data shows this achievement as earned.
 * `null` means the data needed isn't available (not synced / manual-only), so
 * the visitor may claim it themselves.
 */
export function detect(
  a: { verification: Verification },
  player: PlayerData | null,
): boolean | null {
  if (!player) return null;
  const v = a.verification;
  switch (v.type) {
    case "manual":
      return null;
    case "collection_item": {
      // Each slot: obtained (min_count times) -> true, not -> false, or
      // null when its category wasn't returned.
      const states = requiredSlots(v).map((slot) => {
        const items = player.clog?.categories[slot.temple_category];
        return items
          ? (items[slot.item_id] ?? 0) >= (slot.min_count ?? 1)
          : null;
      });
      if ("match" in v && v.match === "any") {
        if (states.includes(true)) return true;
        return states.includes(null) ? null : false;
      }
      if (states.includes(false)) return false;
      return states.includes(null) ? null : true;
    }
    case "green_log": {
      const items = player.clog?.categories[v.temple_category];
      const catalog = player.catalog[v.temple_category];
      if (!items || !catalog?.length) return null;
      const excluded = new Set(v.excluded_item_ids ?? []);
      return catalog.every((id) => excluded.has(id) || (items[id] ?? 0) > 0);
    }
    case "collection_milestone": {
      const slots = player.metrics.collection_log_slots;
      return slots === undefined ? null : slots >= v.min_slots;
    }
    case "skill": {
      const names = v.skills === "all" ? Object.keys(player.skills) : v.skills;
      if (names.length === 0) return null;
      if (names.some((n) => player.skills[n] === undefined)) return null;
      return names.every((n) => player.skills[n] >= v.min_level);
    }
  }
}

// ── Scoring ──────────────────────────────────────────────────────────────────

export interface SourceResult {
  def: PointSourceDef;
  value: number | null;
  points: number;
}

export interface AchievementResult {
  def: AchievementDef;
  /** From data: true / false, or null when it can't be detected. */
  detected: boolean | null;
  earned: boolean;
  /** Earned and contributing points (not superseded by a higher tier). */
  counted: boolean;
}

export interface RequirementResult {
  def: RequirementDef;
  detected: boolean | null;
  met: boolean;
}

export interface ScoreResult {
  /** Minimum requirements to join; pass/fail, no points. */
  requirements: RequirementResult[];
  requirementsMet: boolean;
  sources: SourceResult[];
  achievements: AchievementResult[];
  sourcePoints: number;
  achievementPoints: number;
  total: number;
  rank: RankDef;
  next: RankDef | null;
  pointsToNext: number;
  /** 0–100 through the current rank's band toward `next`. */
  progress: number;
  /** Set when `next` is reachable on points but gated by a requirement. */
  missingRequirement: AchievementDef[] | null;
}

export function score(
  config: RankingConfig,
  player: PlayerData | null,
  claimed: ReadonlySet<string>,
): ScoreResult {
  const sources: SourceResult[] = config.point_sources
    .filter((s) => s.enabled !== false)
    .map((def) => {
      const value = player?.metrics[def.metric as MetricKey] ?? null;
      const points =
        value === null
          ? 0
          : Math.max(0, STRATEGIES[def.strategy].points(value, def.params));
      return { def, value, points };
    });

  const requirements: RequirementResult[] = (config.requirements ?? []).map(
    (def) => {
      const detected = detect(def, player);
      return { def, detected, met: detected === true || claimed.has(def.key) };
    },
  );

  const enabled = config.achievements.filter((a) => a.enabled !== false);
  const evaluated = enabled.map((def) => {
    const detected = detect(def, player);
    return { def, detected, earned: detected === true || claimed.has(def.key) };
  });

  // Highest earned tier per exclusive group.
  const topTier = new Map<string, number>();
  for (const { def, earned } of evaluated) {
    if (!earned || !def.exclusive_group) continue;
    topTier.set(
      def.exclusive_group,
      Math.max(topTier.get(def.exclusive_group) ?? 0, def.tier!),
    );
  }

  const achievements: AchievementResult[] = evaluated.map((r) => ({
    ...r,
    counted:
      r.earned &&
      (!r.def.exclusive_group ||
        topTier.get(r.def.exclusive_group) === r.def.tier),
  }));

  const sourcePoints = round2(sources.reduce((sum, s) => sum + s.points, 0));
  const achievementPoints = achievements.reduce(
    (sum, a) => sum + (a.counted ? a.def.points : 0),
    0,
  );
  const total = round2(sourcePoints + achievementPoints);

  // Walk up the ranks until one isn't met on points or requirements.
  const byKey = new Map(enabled.map((a) => [a.key, a]));
  const satisfied = (key: string) => {
    const want = byKey.get(key);
    if (!want) return false;
    return achievements.some(
      (a) =>
        a.earned &&
        (a.def.key === key ||
          (want.exclusive_group !== undefined &&
            a.def.exclusive_group === want.exclusive_group &&
            a.def.tier! >= want.tier!)),
    );
  };
  const meetsRequirement = (rank: RankDef) =>
    !rank.requires_any_of?.length || rank.requires_any_of.some(satisfied);

  let index = 0;
  while (
    index + 1 < config.ranks.length &&
    total >= config.ranks[index + 1].min_points &&
    meetsRequirement(config.ranks[index + 1])
  ) {
    index++;
  }

  const rank = config.ranks[index];
  const next = config.ranks[index + 1] ?? null;
  const pointsToNext = next ? round2(Math.max(0, next.min_points - total)) : 0;
  const progress = next
    ? Math.min(
        100,
        ((total - rank.min_points) / (next.min_points - rank.min_points)) * 100,
      )
    : 100;
  const missingRequirement =
    next && !meetsRequirement(next)
      ? next.requires_any_of!.flatMap((k) => byKey.get(k) ?? [])
      : null;

  return {
    requirements,
    requirementsMet: requirements.every((r) => r.met),
    sources,
    achievements,
    sourcePoints,
    achievementPoints,
    total,
    rank,
    next,
    pointsToNext,
    progress,
    missingRequirement,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
