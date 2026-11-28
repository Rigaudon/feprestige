// Loads and validates the ranking configuration.
//
// The values live in config.json (format: ranking-config.schema.json), shared
// with feprestigebot. Validation runs at module load, so a bad edit — a typo'd
// category, thresholds out of order, an unknown strategy — fails `next build`
// loudly instead of shipping a calculator that silently miscounts.
//
// To source the config elsewhere later (e.g. a snapshot the bot publishes to
// R2), swap what `rankingConfig` is built from; everything downstream only sees
// a validated RankingConfig.

import raw from "./config.json";
import { STRATEGIES } from "./engine";
import { METRIC_KEYS, requiredSlots, type RankingConfig } from "./types";

export function validateConfig(config: RankingConfig): RankingConfig {
  const errors: string[] = [];
  const fail = (msg: string) => errors.push(msg);

  if (config.schema_version !== 1) {
    fail(`Unsupported schema_version ${config.schema_version}`);
  }

  // Ranks: lowest first, starting at 0, strictly increasing, unique keys.
  if (config.ranks.length === 0) fail("At least one rank is required");
  if (config.ranks[0] && config.ranks[0].min_points !== 0) {
    fail(`The first rank (${config.ranks[0].name}) must start at 0 points`);
  }
  config.ranks.forEach((rank, i) => {
    const prev = config.ranks[i - 1];
    if (prev && rank.min_points <= prev.min_points) {
      fail(`Rank ${rank.name} must need more points than ${prev.name}`);
    }
  });
  dupes(config.ranks.map((r) => r.key)).forEach((k) => fail(`Duplicate rank key "${k}"`));

  // Point sources: registered metric + strategy, valid params.
  dupes(config.point_sources.map((s) => s.key)).forEach((k) =>
    fail(`Duplicate point source key "${k}"`),
  );
  for (const source of config.point_sources) {
    if (!(METRIC_KEYS as readonly string[]).includes(source.metric)) {
      fail(`Point source ${source.key}: unknown metric "${source.metric}"`);
    }
    const strategy = STRATEGIES[source.strategy];
    if (!strategy) {
      fail(`Point source ${source.key}: unknown strategy "${source.strategy}"`);
    } else {
      const problem = strategy.validate(source.params);
      if (problem) fail(`Point source ${source.key}: ${problem}`);
    }
  }

  // Achievements: known category, sane tiers, unique keys and tiers per group.
  const categoryKeys = new Set(config.categories.map((c) => c.key));
  dupes(config.categories.map((c) => c.key)).forEach((k) =>
    fail(`Duplicate category key "${k}"`),
  );
  dupes(config.achievements.map((a) => a.key)).forEach((k) =>
    fail(`Duplicate achievement key "${k}"`),
  );
  const groupTiers = new Map<string, number[]>();
  for (const a of config.achievements) {
    if (!categoryKeys.has(a.category)) {
      fail(`Achievement ${a.key}: unknown category "${a.category}"`);
    }
    if (!Number.isInteger(a.points) || a.points < 0) {
      fail(`Achievement ${a.key}: points must be a whole number >= 0`);
    }
    if ((a.exclusive_group === undefined) !== (a.tier === undefined)) {
      fail(`Achievement ${a.key}: exclusive_group and tier must be set together`);
    }
    if (a.exclusive_group) {
      const tiers = groupTiers.get(a.exclusive_group) ?? [];
      tiers.push(a.tier!);
      groupTiers.set(a.exclusive_group, tiers);
    }
    const v = a.verification;
    const known = ["manual", "collection_item", "green_log", "collection_milestone", "skill"];
    if (!known.includes(v.type)) {
      fail(`Achievement ${a.key}: unknown verification type "${v.type}"`);
    }
    if (v.type === "collection_item") {
      const slots = requiredSlots(v);
      if (slots.length === 0) fail(`Achievement ${a.key}: collection_item needs at least one item`);
      for (const s of slots) {
        if (!Number.isInteger(s.item_id) || !s.temple_category) {
          fail(`Achievement ${a.key}: each item needs item_id and temple_category`);
        }
        if (s.min_count !== undefined && !(Number.isInteger(s.min_count) && s.min_count >= 1)) {
          fail(`Achievement ${a.key}: min_count must be a whole number >= 1`);
        }
      }
    }
  }
  for (const [group, tiers] of groupTiers) {
    dupes(tiers.map(String)).forEach((t) =>
      fail(`Exclusive group ${group}: tier ${t} is used twice`),
    );
  }

  // Rank requirements must point at real achievements.
  const achievementKeys = new Set(config.achievements.map((a) => a.key));
  for (const rank of config.ranks) {
    for (const key of rank.requires_any_of ?? []) {
      if (!achievementKeys.has(key)) {
        fail(`Rank ${rank.name}: requires unknown achievement "${key}"`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid ranking config:\n- ${errors.join("\n- ")}`);
  }
  return config;
}

function dupes(values: string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const v of values) (seen.has(v) ? out : seen).add(v);
  return [...out];
}

export const rankingConfig: RankingConfig = validateConfig(raw as RankingConfig);

/** Temple categories the lookup must fetch to evaluate every achievement. */
export function templeCategories(config: RankingConfig): {
  items: string[];
  greenLogs: string[];
} {
  const items = new Set<string>();
  const greenLogs = new Set<string>();
  for (const a of config.achievements) {
    if (a.enabled === false) continue;
    const v = a.verification;
    if (v.type === "collection_item") {
      for (const slot of requiredSlots(v)) items.add(slot.temple_category);
    }
    if (v.type === "green_log") {
      items.add(v.temple_category);
      greenLogs.add(v.temple_category);
    }
  }
  return { items: [...items].sort(), greenLogs: [...greenLogs].sort() };
}
