// Checks that every competition drop-list entry and item has an icon on the
// OSRS Wiki (see src/discord/events/competition/icons.ts for how names map to
// wiki files). Run after editing a drop list:
//
//   node scripts/check-competition-icons.mjs
//
// For each miss it prints a few wiki files that look like a match; put the right
// one in the entry/item's `icon` field. It also flags files bigger than 64px,
// which are usually a render or artwork rather than an inventory/hiscores icon.
// Exits 1 if anything is missing or oversized.
// Anonymous wiki API reads only (50 files per request, then one search per miss).

import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const compDir = join(root, "src/discord/events/competition");
const { bossIconFile, itemIconFile } = await import(pathToFileURL(join(compDir, "icons.ts")).href);

const API = "https://oldschool.runescape.wiki/api.php";
// The wiki 403s requests without a User-Agent.
const HEADERS = { "User-Agent": "OSRS clan site competition icon check" };

async function api(params) {
  const url = `${API}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`wiki API ${res.status} for ${url}`);
  return res.json();
}

// Every drop list's exported Boss[] arrays.
const wanted = new Map(); // wiki file → where it's used
const use = (file, where) => wanted.set(file, [...(wanted.get(file) ?? []), where]);
const listDir = join(compDir, "droplists");
for (const f of readdirSync(listDir).filter((n) => n.endsWith(".ts"))) {
  const mod = await import(pathToFileURL(join(listDir, f)).href);
  for (const bosses of Object.values(mod).filter(Array.isArray)) {
    for (const b of bosses) {
      use(bossIconFile(b), `${f}: ${b.key}`);
      for (const i of b.items) use(itemIconFile(i), `${f}: ${b.key}/${i.key}`);
    }
  }
}

// Which files exist. A title that only exists as a redirect has no image of its
// own at /images/<name>, so it counts as missing (with the target suggested).
const files = [...wanted.keys()];
const missing = new Map(); // file → suggestions
const oversized = []; // "file (WxH)"
for (let n = 0; n < files.length; n += 50) {
  const batch = files.slice(n, n + 50);
  const data = await api({
    action: "query",
    prop: "imageinfo",
    iiprop: "size",
    titles: batch.map((f) => `File:${f}`).join("|"),
  });
  const norm = new Map((data.query.normalized ?? []).map((x) => [x.to, x.from]));
  for (const page of data.query.pages) {
    const file = (norm.get(page.title) ?? page.title).replace(/^File:/, "").replace(/_/g, " ");
    if (page.missing || !page.imageinfo) missing.set(file, []);
    else if (Math.max(page.imageinfo[0].width, page.imageinfo[0].height) > 64) {
      oversized.push(`${file} (${page.imageinfo[0].width}x${page.imageinfo[0].height}; ${wanted.get(file).join(", ")})`);
    }
  }
}

// Suggestions: a file-namespace search on the name (minus extension / " icon").
for (const file of missing.keys()) {
  const term = file.replace(/\.png$/i, "").replace(/ icon$/i, "");
  const data = await api({ action: "query", list: "search", srnamespace: "6", srlimit: "6", srsearch: term });
  missing.set(file, data.query.search.map((s) => s.title.replace(/^File:/, "")));
  await new Promise((r) => setTimeout(r, 150));
}

console.log(`${files.length} icons checked, ${missing.size} missing, ${oversized.length} oversized.`);
for (const o of oversized) console.log(`! oversized: ${o}`);
for (const [file, suggestions] of missing) {
  console.log(`\n✗ ${file}  (${wanted.get(file).join(", ")})`);
  for (const s of suggestions) console.log(`    ${s}`);
}
process.exit(missing.size || oversized.length ? 1 : 0);
