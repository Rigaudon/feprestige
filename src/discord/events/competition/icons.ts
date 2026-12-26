// OSRS Wiki icons for drop-list entries and items, shown on the competition's
// site page. Derived from the names so most need no config:
//   item → "<Item name>.png"  (the wiki's inventory icon, e.g. "Twisted bow.png")
//   boss → "<Boss name> icon.png"  (the hiscores-style icon, e.g. "Zulrah icon.png")
// Where the wiki's file is named differently (pets with variants, grouped entries
// like "Callisto / Artio", items with a quantity in the file name), set `icon` on
// the item/entry to the wiki file name. `node scripts/check-competition-icons.mjs`
// checks every icon against the wiki and suggests files for the misses.
//
// No imports beyond types, so that script can load this file directly.

import type { Boss, Item } from "./types";

export const itemIconFile = (i: Pick<Item, "name" | "icon">) => i.icon ?? `${i.name}.png`;

export const bossIconFile = (b: Pick<Boss, "name" | "icon">) => b.icon ?? `${b.name} icon.png`;

/** The wiki's direct image URL for a file name (spaces → underscores, like the wiki's own links). */
export const wikiImageUrl = (file: string) =>
  `https://oldschool.runescape.wiki/images/${encodeURIComponent(file.replace(/ /g, "_"))}`;
