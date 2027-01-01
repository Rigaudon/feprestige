// Load-time checks for competition config (called from ../registry.ts), so a
// bad edit fails the build — like ranking/config.ts.

import type { Competition } from "./types";

const keyOk = (k: string) => /^[a-z0-9-]{1,24}$/.test(k);
const womKeyOk = (k: string) => /^[a-z0-9_]+$/.test(k);

export function validateCompetitions(list: Competition[]) {
  const ids = new Set<string>();
  const slugs = new Set<string>();
  for (const c of list) {
    const where = `competition "${c.id}"`;
    if (!/^[a-z0-9-]{1,32}$/.test(c.id)) throw new Error(`${where}: bad id`);
    if (ids.has(c.id)) throw new Error(`${where}: duplicate id`);
    ids.add(c.id);
    if (c.page) {
      if (!/^[a-z0-9-]{1,48}$/.test(c.page.slug)) throw new Error(`${where}: bad page slug "${c.page.slug}"`);
      if (slugs.has(c.page.slug)) throw new Error(`${where}: duplicate page slug "${c.page.slug}"`);
      slugs.add(c.page.slug);
    }
    if (!(Date.parse(c.start) < Date.parse(c.end))) throw new Error(`${where}: start must be before end`);
    if (c.teams.length === 0) throw new Error(`${where}: no teams`);
    const raidCount = c.bosses.filter((b) => b.kind === "raid").length;
    const bossCount = c.bosses.length - raidCount;
    // The picker: one dropdown if it all fits in 25, else Raids + bosses in 25s,
    // in at most 5 rows (interactions.ts bossMenus).
    const menus = c.bosses.length <= 25 ? 1 : (raidCount ? 1 : 0) + Math.ceil(bossCount / 25);
    if (c.bosses.length === 0 || raidCount > 25 || menus > 5) {
      throw new Error(`${where}: need 1+ entries, at most 25 raids, and at most 5 dropdowns (got ${menus})`);
    }
    if (Date.parse(c.start) % 60_000 !== 0 || Date.parse(c.end) % 60_000 !== 0) {
      throw new Error(`${where}: start/end must be on a whole minute (the events tick is per minute)`);
    }
    if (c.bounty && !(Number.isInteger(c.bounty.everyMinutes) && c.bounty.everyMinutes >= 1)) {
      throw new Error(`${where}: bounty.everyMinutes must be a whole number >= 1`);
    }
    if (c.bounty?.multiplier !== undefined && !(c.bounty.multiplier >= 1)) {
      throw new Error(`${where}: bounty.multiplier must be >= 1`);
    }
    if (c.groupBonus !== undefined && !(c.groupBonus >= 0 && c.groupBonus <= 10)) {
      throw new Error(`${where}: groupBonus must be a fraction >= 0 (0.25 = +25%)`);
    }
    if (c.bounty?.bosses !== undefined && !(Number.isInteger(c.bounty.bosses) && c.bounty.bosses >= 0)) {
      throw new Error(`${where}: bounty.bosses must be a whole number >= 0`);
    }
    let lastPhase = Date.parse(c.start);
    for (const p of c.bounty?.phases ?? []) {
      const from = Date.parse(p.from);
      const every = c.bounty!.everyMinutes * 60_000;
      if (!(from > lastPhase && from < Date.parse(c.end))) {
        throw new Error(`${where}: bounty phase "${p.from}" must be after start and the previous phase, and before end`);
      }
      if ((from - Date.parse(c.start)) % every !== 0) {
        throw new Error(`${where}: bounty phase "${p.from}" must fall on a slot boundary (start + a multiple of everyMinutes)`);
      }
      if (!(Number.isInteger(p.bosses) && p.bosses >= 0)) {
        throw new Error(`${where}: bounty phase "${p.from}": bosses must be a whole number >= 0`);
      }
      lastPhase = from;
    }
    const unique = (keys: string[], what: string) => {
      for (const k of keys) if (!keyOk(k)) throw new Error(`${where}: bad ${what} key "${k}"`);
      if (new Set(keys).size !== keys.length) throw new Error(`${where}: duplicate ${what} key`);
    };
    const womKeys = (keys: string[] | undefined, what: string) => {
      for (const k of keys ?? []) {
        if (!womKeyOk(k)) throw new Error(`${where}: ${what} has bad WOM key "${k}"`);
      }
    };
    unique(c.teams.map((t) => t.key), "team");
    unique(c.bosses.map((b) => b.key), "boss");
    for (const b of c.bosses) {
      if (b.items.length === 0 || b.items.length > 25) {
        throw new Error(`${where}: boss "${b.key}" needs 1–25 items`);
      }
      unique(b.items.map((i) => i.key), `item (${b.key})`);
      womKeys(b.womKeys, `boss "${b.key}"`);
      for (const i of b.items) womKeys(i.womKeys, `item "${b.key}/${i.key}"`);
    }
  }
}
