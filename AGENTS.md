<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Project: FE Prestige — clan site

A welcome/landing site with informational tabs for a video-game clan. It is being
built **on behalf of non-technical people** who will own and edit the content, then
take over maintenance after handoff. Two constraints shaped every decision:

- **Handoff-safe:** no custom auth or database to operate; every account (domain,
  host, CMS) ends up owned by the clan. Editing is done by non-developers.
- **Cost-minimized:** free hosting tier; the only guaranteed cost is the domain.

## How it fits together (architecture)

Content lives in **Sanity** (a hosted CMS), *not* in this repo or the web host. This
Next.js app is a **reader** of that content; the embedded Studio at `/admin` is a
**writer**.

```
Sanity Cloud (Content Lake: JSON docs + image CDN + auth)
   ▲ writes (editor login)        ▲ reads (GROQ)        │ webhook on Publish
   │                              │                     ▼
Studio at /admin                Next.js on Cloudflare (build-time fetch → static HTML;
(React app, runs in the           /api/revalidate refreshes cache on publish)
 editor's browser)                     │ plain HTTP, no login
                                       ▼
                                  Visitor's browser (static pages; never touches Sanity)
```

- **Public pages are statically generated** (SSG) — content is fetched server-side at
  build time and baked into HTML. Visitors' browsers never contact Sanity.
- **The Studio** is a client-only React app served from `/admin`; it talks directly to
  Sanity and is gated by each editor's own Google/GitHub/email login (no auth code here).
- **Updates reach the site** either automatically (1h `revalidate`) or near-instantly via
  a signed Sanity webhook → `/api/revalidate` → `revalidateTag`.

## Stack

- Next.js 16 (App Router, TypeScript, Turbopack) + Tailwind CSS v4 (CSS config, no
  `tailwind.config.js`).
- Sanity v6 + `next-sanity` v13 (GROQ queries, Portable Text, `@sanity/image-url`).
- Deploy: Cloudflare Workers via `@opennextjs/cloudflare` (+ `wrangler`).

## Key facts

- Sanity **project id `k00wzpm0`**, dataset **`production`** (public), API version
  `2025-01-01`. Public dataset ⇒ **no API token anywhere**; reads are anonymous, writes
  require an editor login.
- Env vars live in `.env.local` (gitignored; `.env.example` is the template). Only
  `NEXT_PUBLIC_*` values reach the browser (project id / dataset / api version — all
  public). `SANITY_REVALIDATE_SECRET` is server-only (used solely in the webhook route).

## Content model (`src/sanity/schemaTypes/`)

- **`siteSettings`** (singleton): clan name, tagline, logo, primary CTA, social links, footer.
- **`page`** (the tabs): `title`, `slug`, `isHome`, `showInNav`, `navOrder`, `heroImage`,
  `body` (Portable Text). Nav is derived from pages where `showInNav == true`; exactly one
  page has `isHome == true` and renders at `/`.
- **`member`** (optional roster): schema exists; roster tab not yet wired up.

## Where things are

```
src/app/(site)/       public site: layout (nav/footer), home page, [slug] tabs, drops/
src/app/(site)/events/[event]/  public competition pages (/events/<slug>): live points, bounty, drop list
src/app/(studio)/admin/[[...tool]]/   embedded Studio (client-only, ssr:false)
src/app/api/revalidate/route.ts       signed Sanity webhook → revalidateTag
src/app/api/discord/sync/route.ts     secret-gated Discord→R2 ingest (backfill/incremental/recaption)
src/app/api/wiki/sync/route.ts        secret-gated OSRS wiki→R2 combat-achievements ingest
src/app/api/discord/events/route.ts   secret-gated scheduled Discord event posts (cron-driven)
src/components/       Nav, Footer, Hero, PortableText, Studio; drops/ (carousel, DiscordText); wom/; wiki/
src/sanity/           client.ts env.ts image.ts queries.ts types.ts + schemaTypes/
src/discord/          Drops ingest: env client messages sync types (re-hosts images to R2)
src/wom/              Wise Old Man integration (roster/hiscores/gains)
src/wiki/             OSRS wiki integration (combat achievements): env ca client sync types
src/ranking/          Rank calculator: config.json (+ schema) config engine temple types
src/app/api/rank/lookup/route.ts      public TempleOSRS lookup for the rank calculator
src/app/api/rank/submit/route.ts      signed-link post of a calculator result to an application channel
src/app/api/discord/interactions/route.ts  Discord Interactions Endpoint (apply button/modal/close)
src/app/api/discord/applications/route.ts  secret-gated: post/edit the Apply panel
src/app/api/discord/competitions/route.ts  secret-gated: launch / refresh a competition board
src/app/api/competition/live/route.ts      public: a competition's team points + current bounty (polled by its page)
src/discord/events/                   Discord events: registry.ts (scheduled posts + competitions), run cron kinds/ competition/
src/discord/applications/             Clan applications: config (ids, questions) interactions token link verify
sanity.config.ts sanity.cli.ts        Studio/CLI config (root)
next.config.ts open-next.config.ts wrangler.jsonc
```

## Drops (drop of the week) — `src/discord/`

A curated image feed mirrored from a Discord channel (moderators post/forward member loot
drops). Unlike Sanity content, it's a separate ingest → storage → read pipeline:

- **Ingest → R2:** `POST /api/discord/sync` (bearer `DISCORD_SYNC_SECRET`) pulls channel
  messages with the bot token, extracts images from **both** direct attachments **and
  forwarded `message_snapshots`**, dedups by attachment id, and re-hosts them to the
  `feprestige-drops` R2 bucket — Discord CDN urls are signed and **expire (~24h)**, so we
  must re-host. A `manifest.json` in the bucket holds the drop records + backfill/incremental
  cursors. Modes: `?mode=backfill` (drain history, batched — re-run until `done:true`),
  `?mode=incremental` (new drops), `?mode=recaption` (rewrite captions in place).
- **Read → page:** `/drops` reads the public `manifest.json` over HTTP (Next Data Cache, tag
  `discord-drops`, 1h revalidate — same pattern as `womFetch`), rendered newest-first by
  `DropsCarousel`. Images are served from the bucket's public **r2.dev** URL via
  `NEXT_PUBLIC_DROPS_CDN_BASE`; the manifest stores **keys only**, so moving to a custom
  subdomain later is a one-line env change with no re-ingest.
- **Captions:** `DiscordText` renders Discord markup (bold/italic/strike/code/spoiler,
  custom emoji as images, mentions/channels as chips). Underscore-italics are intentionally
  not parsed so item names like `twisted_bow` render literally.
- **Auto-update:** a **Cloudflare Cron Trigger** (`wrangler.jsonc` `triggers.crons`, every
  15 min) fires `custom-worker.ts`'s `scheduled` handler, which calls `?mode=incremental`
  in-process — this is the reliable **primary** schedule. A GitHub Actions cron
  (`.github/workflows/drops-sync.yml`, hourly) is a **fallback** hitting the same route over
  HTTP (needs repo secret `DISCORD_SYNC_SECRET`). We moved off GitHub-cron-as-primary because
  its `schedule:` is best-effort and was leaving runs queued for hours (drops stopped
  updating). The page's `after()` also schedules a throttled incremental sync on revalidation,
  but that only fires on a visit that lands on a revalidation, so it's a best-effort supplement.
- **Custom worker entrypoint:** to add the cron `scheduled` handler we wrap the
  OpenNext-generated `.open-next/worker.js` (which only exports `fetch` and is rebuilt every
  deploy) in `custom-worker.ts` and point `wrangler.jsonc` `main` at it (the OpenNext-sanctioned
  pattern). It re-exports the OpenNext Durable Objects and is excluded from tsconfig/eslint
  (imports build-only output; wrangler's esbuild bundles it). `DISCORD_SYNC_SECRET` must be set
  as a worker secret for the cron to authenticate to the route.
- **Env:** `NEXT_PUBLIC_DROPS_CDN_BASE` (public, **build-time**; defaults to
  `https://drops.feprestige.com` baked into `env.ts` so a build that doesn't load the
  gitignored `.env.local` — fresh checkout, Cloudflare git-integration build — can't silently
  drop the tab/images), `DISCORD_BOT_TOKEN` + `DISCORD_SYNC_SECRET` (**runtime** secrets),
  `DISCORD_DROPS_CHANNEL_ID` (optional; defaults to the clan channel). R2 binding
  `DROPS_BUCKET` in `wrangler.jsonc`.
- **Mentions:** `<@id>` tokens resolve to `@name` from the message payload, falling back to
  `GET /users/{id}` for forwarded snapshots (which omit the `mentions` array). Resolved names
  are cached in the manifest's `users` map (fetched once, ever). Only ids that no longer
  resolve (e.g. deleted users) degrade to a neutral chip. Run `?mode=recaption` once after a
  deploy to fix drops ingested before this existed.

## Discord events — `src/discord/events/`

Short-lived (≈ a week) clan campaigns that run entirely in Discord: **scheduled posts** (a
channel gets a post on its own schedule) and **team competitions** (drop races with
submissions, review and a live board message). Both are configured in one file,
`events/registry.ts` (`EVENTS` + `COMPETITIONS`), and share one per-minute tick, which also
re-renders competition boards when their **bounty** (rotating bonus raid/bosses) changes.
No Gateway, nothing always-on (free tier). This is the shipped, Discord-native counterpart to the planned
bingo engine in `EVENTS.md`, which is designed to reuse its model — see that file.

### Scheduled posts

- **Kind vs instance.** A *kind* (`kinds/*.ts`) is reusable logic: a factory taking options and
  returning a `PostBuilder` (`(ctx) => Promise<ScheduledPost | null>`; `null` skips the tick).
  An *instance* is an entry in `registry.ts`: `id`, `channelId`, `start`/`end` (ISO with offset;
  active while start <= tick < end), `cron` (5-field, numeric only), optional `timeZone` (IANA,
  default UTC), and `post: someKind({...})`. To add an event: write/reuse a kind, add a registry
  entry, commit, push, deploy. `kinds/hello-world.ts` is the template.
- **One base tick.** Cloudflare crons are fixed at deploy and the free plan allows only a few,
  so events don't get their own triggers. `* * * * *` (`wrangler.jsonc` + `EVENTS_CRON` in
  `custom-worker.ts`, keep in sync) calls `/api/discord/events?at=<scheduledTime>` every minute;
  `run.ts` posts for each event whose window contains that minute and whose crontab matches it
  (`cron.ts`, Vixie DOM/DOW semantics). Matching uses the tick's *scheduled* minute, so a late
  invocation still matches. A missed tick is just skipped (no catch-up, no dedupe state).
- **Isolation.** Each event is try/caught; a bad crontab or failed post shows up as
  `status: "error"` in the route's JSON and doesn't block the others. Posts use
  `allowed_mentions: {parse: []}` so they never ping. The bot needs View Channel + Send
  Messages in each target channel.
- **Kinds so far:** `hello-world` (template, unused) and `bounty` — one random raid from
  `RAIDS` (CoX/ToB/ToA/Fractured Archive) + 3 distinct random bosses. The boss pool is the
  `bosses` keys of the clan's WOM bulk-hiscores (group id from Sanity, shared 1h cache with the
  Hiscores page; static `METRIC_PROPS` fallback), minus every raid/variant key. **No
  back-to-back repeats:** it reads the channel history (up to 5×100 msgs) for the newest
  *bot-authored* `Active Bounty:` post and excludes its raid + bosses — the channel is the state,
  no storage. Needs Read Message History; if that read fails the tick errors instead of risking
  a repeat. (Competitions don't use this kind — their bounty is a seeded schedule, below.)
- **Competition boards ride the same tick:** `run.ts` also re-renders each launched
  competition's board at its start, its end, and every bounty slot boundary (results
  `board:<id>`; force one with `?event=board:<id>`), and at each boundary posts the new bounty
  as an embed in the submissions channel (`announceBounty`; result `bounty:<id>`). Each slot is
  announced at most once — claimed in state (`announcedFrom`, the slot's start time, so changing
  `everyMinutes` can't silence it) before posting — and only on
  scheduled ticks of launched competitions (never on a forced refresh or dry run). **Pre-armed:**
  Cloudflare fires crons 10–30s into the minute, so the tick for the minute *before* a boundary
  sleeps until the exact boundary (+250ms) and does that work then; the boundary's own tick still
  runs as an idempotent fallback. (Scoring never depended on this — slots are exact times.)
- **Manual:** `POST /api/discord/events` (bearer `DISCORD_SYNC_SECRET`) with `?dryRun=1`,
  `?at=<ISO|ms>`, or `?event=<id>&force=1` (post one event now, ignoring window/cron).

### Team competitions — `events/competition/`

Team vs team drop races, on the same Interactions Endpoint as applications (custom ids
starting `comp:` and the `/competition` command are routed here by `api/discord/interactions`).

- **Config is code:** a `Competition` const in `events/registry.ts`, listed in `COMPETITIONS` —
  `id`, `title`, `start`/`end` (submissions only inside the window; reviewing keeps working
  after it), `channels` (`board`, `submissions`), `teams` (`key`, `name`, `role`),
  `approverRoles`, `adminRoles`, optional `bounty: {everyMinutes, multiplier (1.5), bosses (3),
  seed?}` (turns the rotating bounty on), and `bosses` → `items` (`key`, `name`, `points`).
  Long drop lists live in `competition/droplists/` (the Fe Prestige Hunt one is normalized from
  the organisers' spreadsheet: official OSRS names, points = sheet ÷ 20 rounded half-up, and
  each line's comment keeps the sheet's points + wording). Entries are
  `kind: "raid"` or boss (default); **a raid's variants count as the raid** (CM / Hard Mode /
  Expert drops are listed under it). `womKeys` (WOM boss keys, per entry or per item for grouped
  entries like Dagannoth Kings) are reference data for future auto-matching only. Validated at
  load (`competition/validate.ts`: ≤25 items per entry, ≤25 raids, ≤5 picker dropdowns). Roles
  are a snowflake id or a name (case-insensitive, like the rank roles) — **prefer ids**: role
  checks then read the member's roles straight from the interaction with no Discord call (faster
  buttons); names cost a role-list fetch (cached 60s per isolate). List ids with
  `node --env-file=.env.local scripts/swap-discord-role.mjs roles <guild id>`.
- **Team = Discord role.** The team's **displayed name is the role's current name** (`withRoleNames`;
  config `name` is only the fallback), so renaming a team role in Discord renames the team on the
  next board render (`/competition refresh` to force) — no deploy. Re-run the commands
  registration to refresh the `/competition adjust` team labels. A member must hold exactly one team role to submit; the team is
  stored on the submission, so moving someone later doesn't move their old points.
- **Deploy (and launch) lock the channels** (`competition/channels.ts`): the per-minute events tick
  locks every not-yet-ended competition's channels on its first run after a deploy that adds the
  competition or changes its channel ids (tracked as `lockedChannels` in state; result
  `lock:<id>`), and re-checks hourly to undo hand edits. Launch locks too. on the board + submissions channels,
  posting (Send Messages, threads) is denied to @everyone and stripped from every role/member
  overwrite that allowed it; the bot gets an explicit allow; admins bypass overwrites. Who can
  *view* is untouched, and buttons/dropdowns need no posting permission. Idempotent; it unsyncs
  the channels from their category's permissions.
- **One public message — the board.** `?action=launch` posts it once: title, time range + live
  countdown (`<t:…:R>` updates client-side, no
  edits needed), the current bounty + when the next one starts, team scores, the **Submit a
  drop** button (disabled once ended) and **See point values** (`competition/points.ts`: an
  ephemeral, only-you view of the drop list, one section at a time — Raids / Bosses A–K / L–Z,
  switched in place — because all ~200 drops exceed a message's 6000-char embed limit; bounty
  entries marked 🎯 with their boosted value; no I/O, so instant). Every change after that — submission, decision,
  adjustment, bounty rotation, the end —
  **edits that message**; nothing new is posted except submissions + bounty announcements (in
  the submissions channel) and `/competition adjust` notices. Re-running launch edits the saved board (re-posts only if
  it was deleted); `&messageId=` adopts an existing bot message instead.
- **Flow:** board **Submit a drop** → ephemeral boss picker (one dropdown if ≤25 entries, else
  **Raids** + **Bosses A–K / L–Z…** in 25s, sorted ignoring "The", up to 5 dropdowns) → modal (Label-wrapped item
  dropdown, File Upload of exactly 1 image, optional note, and — if `groupBonus` is set — a
  **Group bonus** Checkbox, the modal's 5th and last component slot) → the bot **re-uploads** the
  screenshot (modal upload urls expire) to the submissions channel with **Approve / Deny** →
  decided ones get **Undo**. No DMs: each approve / deny / undo is announced in a **reply** to the
  submission that pings only the submitter (edits never notify). Discord only delivers that ping
  if the submitter can view the submissions channel. Approvers =
  Administrator or an `approverRoles` role, and can't review their own submission
  (Administrators can, for testing). Bounty targets are marked 🎯 in both dropdowns and on the
  submission.
- **Bounty = a seeded schedule, not stored rolls** (`competition/bounty.ts`). The window is cut
  into `everyMinutes` slots from `start`; slot n's raid + bosses come from one sfc32 PRNG stream
  walked from slot 0, each draw excluding the previous slot's picks (zero back-to-backs whenever
  the pool has enough fresh entries; otherwise it tops up rather than stalls). It names **drop-list
  entries** — one raid entry + N boss entries — so grouped entries (Dagannoth Kings, Callisto /
  Artio, Nightmare / Phosani's) are one target, never split. Any moment's bounty is recomputable from config — scoring,
  board and the admin listing call the same function. The seed is **HMAC(DISCORD_SYNC_SECRET,
  "bounty:v1:<id>:<seed>")** because the repo is public: the code alone can't predict bounties.
  **Freeze the bounty block, `start` and the drop list's entries (adding/removing, keys, kind)
  once launched** — changing them reshuffles every slot, past ones included (and re-scores).
  Renaming entries or changing items/points is safe. Rotating the secret would also reshuffle every slot.
  **The one safe mid-event bounty change is appending a `bounty.phases` entry** (`{from, bosses}`,
  e.g. 6 bosses for the final 48h): slots before `from` consume the same draws and come out
  identical. `from` must be a slot boundary (validated), and the phase must be **deployed before
  `from`**, or the slots it now covers get reshuffled and re-scored.
- **Scoring is a fold, never stored:** `drop = round(base × (1 + bounty extra + group extra))`,
  where bounty extra = `bounty.multiplier − 1` if the drop's entry is in the bounty slot active
  when it was *submitted*, and group extra = `groupBonus` (0.25) if the submitter ticked **Group
  bonus** (≥1 other clan member in the group; self-claimed, stored as `group: true`, reviewers
  deny a false claim). The bonuses **add**, not compound (🎯 + group = ×1.75).
  `team = Σ approved drops + Σ adjustments` (`competition/score.ts`, pure). Changing points or the multiplier re-scores
  retroactively. Bounty timing is by submission time — a drop submitted after the rotation
  misses the bonus. Don't rename team/boss/item `key`s mid-event (names are free).
- **State:** `competitions/<id>/state.json` in the `feprestige-drops` bucket (public via r2.dev,
  like the other manifests): submissions, adjustments, the board message id, the last announced
  bounty slot's start (bounties themselves are derived, not stored).
  Writes are etag-conditional with retry, so simultaneous clicks can't double-count or clobber.
- **Secret code** (`secretCode: true`, `competition/code.ts`): at the start the bot posts the
  organisers' code with **@here** in the board channel. That's the only automated post allowed to
  ping (`allowed_mentions: {parse: ["everyone"]}`). **Posted once:** claimed in state
  (`codeAnnouncedAt`) before posting, and released if the post fails. It rides the start boundary's
  pre-armed board work, and every later scheduled tick retries it until it's posted, so a missed
  start tick or a late launch still gets it out. It needs a launched board. **Never in the repo or
  state** (both public): the code is the worker secret `COMPETITION_CODE_<ID>` (dashes →
  underscores, e.g. `COMPETITION_CODE_PRESTIGE_HUNT_2026`), set before the start with
  `npx wrangler secret put <name>` (it prompts for the value). If it's unset at the start, ticks report an error and
  post nothing until it's set. Check it with `action=code` (below).
- **Board scores** show, per team, points, drops, top 3, bounty bonus and adjustments. Status
  changes only PATCH a submission message's `content` + `components`, never its embeds (which
  point at the uploaded attachment).
- **Manual points — `/competition`** (Administrator or the competition's `adminRoles`; today
  Moderator/Co-Owner/Staff): `adjust team points reason` (negative subtracts; announced publicly
  with an **Undo** button), `adjustments` (ephemeral list with `#` ids + net per team),
  `remove id`, `refresh` (re-render the board). Optional `event` defaults to the competition
  running now, else the next to start, else the latest ended. Adjustments are kept in state (removed ones are marked, not deleted). Registered
  **with** `/application` in one call (`POST /api/discord/applications?action=commands`) because
  Discord's bulk register replaces every guild command — re-run it after changing teams or
  competitions in `registry.ts` (their dropdown choices are baked into the registration).
- **Admin:** `POST /api/discord/competitions?event=<id>&action=launch[&messageId=]`,
  `...&action=refresh` (re-render + return scores), `...&action=bounties[&at=<ISO|ms>]` (the full
  bounty schedule, past and future, or the slot at a time — secret-gated because it reveals
  future bounties), `...&action=code` (the secret code, or null if its secret isn't set, and
  when it was posted). Bearer `DISCORD_SYNC_SECRET`.
- **Post-event recap** (`competition/recap.ts`): `...&action=recap` previews a two-embed stats
  message (standings + MVPs, top 10 scorers, highlights such as biggest drop, most drops,
  bounty hunter and most common drop, then how often each raid/boss was rolled, what paid out
  and what never did, and the best bounty slot). It's computed like the board and never
  stored. `&post=1` posts it in the board channel, or edits the recap posted before (id saved
  as `recap` in state). Posting is refused before the end or while submissions are pending, unless
  `&force=1`. It isn't automatic because reviews carry on after the end. Before the end it only counts started slots,
  so a preview never reveals a future bounty.
- **Screenshots live in Discord, not R2:** each is re-uploaded as an attachment on its
  submission message (≤ ~9.5 MB, the bot upload cap), so storage is free and unlimited; R2 only
  holds the small state JSON. Deleting a submission message (or the channel) deletes its proof.
- **Public page — `/events/<slug>`** (`competition/public.ts`, `components/competition/`): set
  `page: {slug, navTitle?}` on a competition to give it a site page, listed under **Events** in
  the sidebar (omit it for test runs; URL-only, safe to change). It shows time left, the current
  bounty + time until the next one, team points (totals and drop counts only — no member names)
  and the whole drop list with a search box (bounty entries marked 🎯 with their boosted value).
  The page is **static** (config only, prerendered); the live part polls public
  `GET /api/competition/live?event=<id>` — every 60s while the tab is visible, on returning to the
  tab, and ~1.5s after each bounty rotation — and the countdowns tick client-side, so nobody has
  to refresh. That route computes per request (R2 state + the secret-keyed schedule + cached role
  names) and only ever returns the bounty active *now*, never a future one.
- **Icons** (`competition/icons.ts`) are hotlinked from the OSRS Wiki, derived from names: item →
  `<Item name>.png` (inventory icon), entry → `<Entry name> icon.png` (hiscores icon). The wiki's
  file names are case-sensitive and often capitalise where the in-game name doesn't (`Jar of
  Swamp.png`, `Pet Snakeling.png`), and grouped entries/raids have no icon of their own, so those
  set `icon: "<wiki file name>"` in the drop list. After editing a drop list run
  `node scripts/check-competition-icons.mjs` (prefix `NODE_USE_ENV_PROXY=1` on the Mac): it checks
  every icon against the wiki API, suggests files for misses, and flags images over 64px (a render
  rather than an icon — e.g. `Gull.png` is a seagull, the pet is `Gull (pet).png`). A missing icon
  just leaves an empty slot. Don't test wiki images with curl's fake browser UA: the wiki's bot
  check 403s it ("Please wait"); a descriptive UA or a real browser is fine.

## Combat Achievements — `src/wiki/`

A clan CA leaderboard at `/combat-achievements`, sourced from the OSRS Wiki rather than WOM
(WOM has no CA data). Same ingest → R2 → read shape as Drops, for the same reason: it needs one
request **per member**, which can't happen in a page render.

- **Two upstreams, both anonymous.** (1) `sync.runescape.wiki/runelite/player/{name}/STANDARD` —
  the RuneLite **Wiki Sync** plugin backend, returning whatever that player last synced. It
  **403s without a `User-Agent`**, only accepts the `STANDARD` world type, and answers
  `400 NO_USER_DATA` for players who've never used the plugin (~45 of our 300 — normal, they're
  just hidden from the page). (2) the wiki's `action=bucket` API for the task table (below).
- **Rate limit is real and undocumented.** 300 requests at concurrency 6 got `429` on 177 of them;
  fully sequential got zero. The ingest is sequential with a 150 ms gap and one 429 retry. Don't
  "optimise" it into parallel fetches.
- **Nothing about CAs is hardcoded except the 1/2/3/4/5/6 points per tier.** Jagex adds and
  retunes CAs regularly, so the id→tier table is fetched live from the wiki's Bucket extension —
  `bucket("combat_achievement").select("id","tier").limit(5000).run()`, one request, ~18 KB, the
  same query the wiki's own `Module:Combat Achievements` runs. Task counts, per-tier point pools
  and the reward thresholds are all **derived** from it in `ca.ts`. A tier's threshold is the
  cumulative point pool of that tier and every lower tier (so Grandmaster = every CA point),
  matching the wiki's `Module:Globals/data`. Today that derives to 655 tasks / 2697 points, but
  those numbers appear nowhere in the code — don't reintroduce them.
- **Ingest:** `POST /api/wiki/sync` (bearer `DISCORD_SYNC_SECRET` — that's the site's single shared
  ingest secret despite the name). Walks the WOM roster `?batch=` members per run (default 20,
  keeping it to 23 of the free tier's 50 subrequests), persisting every 5 so a CPU-limit kill
  can't stall the cursor. At `cursor === 0` it refreshes the task table + roster and prunes
  ex-members. `?mode=rescore` re-derives everyone's counts from stored data with **no** player
  fetches — the cheap way to absorb a CA release immediately.
- **Manifest** lives at `wiki/manifest.json` in the **existing `feprestige-drops` bucket** (no new
  binding/env/DNS to hand off), read by the page over HTTP with tag `wiki-ca` + 1h revalidate. It
  inlines the task table, so the page can never render counts against a mismatched table. Each
  player stores a **base64 bitmap** of completed ids (~110 chars) alongside the derived counts,
  which is what makes `rescore` possible.
- **Staleness:** the sync API stamps responses with the *request* time, not the player's last sync,
  so a member who quit two years ago looks identical to one who synced today. The manifest's per
  player `u` (last time the numbers actually changed) is the only signal we have.
- **Cron:** `7,27,47 * * * *` in `wrangler.jsonc`, dispatched in `custom-worker.ts` by matching
  `controller.cron` against `WIKI_CRON` (keep the two in sync). Deliberately a different tick from
  the drops `*/15` job, because the 50-subrequest cap is per invocation. A full pass over ~300
  members takes ~4h, which is ample — the data only moves when a member reopens RuneLite.
- **Manual fill / fallback:** `.github/workflows/wiki-sync.yml` (Actions tab → Run workflow) drains
  the whole roster in one go by looping the route until it reports `wrapped: true`, with `mode` and
  `batch` inputs. Use it to fill the board immediately instead of waiting out the cron, or to drive
  the ingest from a network that can't reach `feprestige.com` (the dev Mac's corporate proxy 403s
  it). Its `schedule:` is a deliberately light backup — a few batches every 6h — so it can't run
  long enough to race the Cloudflare cron over the manifest.

## Rank calculator — `src/ranking/`

`/rank-calculator`: enter an RSN → see the rank you'd start at, and tick off what the data can't
verify. A what-if for the new ranking system that **feprestigebot** scores
(`../feprestigebot`, `services/scoring.py` + `config/default_*.py`).

- **Config is data:** `src/ranking/config.json`, format `ranking-config.schema.json` (v1) — ranks
  (lowest first, first at 0, optional `requires_any_of` achievement gate), point sources
  (`metric` × `strategy`, e.g. `linear` multiplier), categories, achievements (points, optional
  `exclusive_group`+`tier` where only the top earned tier counts, and a `verification` of
  `manual | collection_item | green_log | collection_milestone | skill`). `collection_item` is one
  slot (`item_id` + `temple_category`) or `items: [...]` that must all be obtained, across
  categories if needed (e.g. Voidwaker pieces) — or any one with `match: "any"` — each with
  optional `min_count` (Temple returns per-item counts). `requirements` is a separate pass/fail
  list (minimum stats + key items to join, no points) using the same verification types; its
  keys share one namespace with achievements. Zenyte jewellery isn't in the clog, so Torture /
  Anguish / Tormented are each assumed met at 3+ zenyte shards (`min_count: 3`). Icons: `icon_url` (OSRS Wiki `/images/<File>.png` — use the small inventory
  icon, not `_detail`) wins over `icon_item_id` (RuneLite item-icon cache), which defaults to the
  first clog slot. Designed as the
  **shared contract** with the bot (mirrors its planned point_sources/ranks-as-data model;
  decimals as strings). Values were seeded from the bot's defaults — change values here, bump
  `config_version`. `config.ts` validates at module load, so a bad edit fails the build.
- **Data:** `GET /api/rank/lookup?rsn=` fetches TempleOSRS server-side (same endpoints/fields as
  the bot: primary-rate EHP/EHB via `player_stats.php?bosses=1` — without `bosses=1` there's no
  EHB — plus the clog for just the configured categories, and `categories.php` for green-log
  catalogs). Cached 10 min per player / 1 day for the catalog. Temple returns errors as HTTP 200
  `{error:{Code,Message}}`; 402 = not on Temple / clog not synced.
- **Scoring runs in the browser** (`engine.ts`, pure). Auto-verifiable items Temple confirms are
  locked-checked; everything else (manual, or not detected/stale) can be ticked. Manual-only
  exclusive groups (CA tiers) render as a dropdown. Nothing in the engine or UI names a specific
  source, achievement or rank.

## Clan applications — `src/discord/applications/`

Replaces Tickets v2's "CLICK TO APPLY" (its "REQUEST RANK" button stays on Tickets v2). Runs on
the same Worker and bot application as drops/events, with **no Gateway**: Discord POSTs button
clicks/modal submits to `/api/discord/interactions` (the app's Interactions Endpoint URL),
signed with Ed25519 (`verify.ts`; public key baked in `config.ts`). We must answer within 3s,
so slow work answers "deferred" and finishes in `after()`, then edits the original response.
Setting an Interactions Endpoint URL routes *all* of the app's interactions here, so a
Gateway bot on the same application would stop receiving them.

- **Flow:** Apply panel button → Discord modal (`QUESTIONS`, max 5; Label components so the
  full question fits as the description — classic labels cap at 45 chars) → bot creates
  `application-<username>` under the **applications category**, posts the answers, pings,
  adds an "Open rank calculator" link button, and **sets the applicant's server nickname to their
  RSN answer** (best effort: Discord refuses for the owner / members above the bot's top role,
  which just posts a "set it by hand" note in the channel) → applicant sends their result from the site →
  staff press **Close application** (confirm) → channel moves to the newest
  `application archive N` with room (Discord caps a category at 50; a full one spawns N+1 with
  the same permissions) and gets the archive's permissions **copied explicitly** (only
  Moderator/Staff see archives; the member and @applications lose access). Don't rely on
  `lock_permissions`: Modify Channel ignores it (it only works on the channel-positions
  endpoint), which left some closed channels visible. `?action=resync-archives[&dryRun=1]`
  resets every archived channel to its category's permissions (also fixes hand-dragged ones).
- **People are configured in Discord, not code:** new channels copy the applications
  category's permission overwrites (+ the applicant), the ping goes to every role the category
  grants View Channel, and "staff" = Administrator or a role the channel grants View Channel
  (today: `@applications`). Change who handles applications by editing the category — no deploy.
  Applicants only get a member overwrite, so they never count as staff (staff testing with
  their own application can still close it).
- **Rank requests** (replaces Tickets v2's "REQUEST RANK"): a second panel button. No
  questions — it opens `rank-<username>` in the same category (topic `Rank request from <@id>`,
  one open per member, independent of applications) with the same calculator link and Close
  button. The link token carries `k: "rank"` and the member's server nickname as the RSN
  hint (no "differs from form" warning). Unlike applications, it pings **Moderator, Co-Owner,
  Staff** (`RANK_REQUEST_ROLE_IDS` in `config.ts`) and grants them access on top of the
  category's permissions — so those roles count as staff there.
- **Ranking-system panel:** the same "Request rank" button also lives on its own panel in
  📈〢ranking-system (`RANKING_CHANNEL_ID`); post/edit it with `...?action=panel&panel=ranking`.
- **`/application rank rank:<choice> [user]`** (not `/rank` — another bot owns it) (Administrator or `RANK_REQUEST_ROLE_IDS`): gives the
  member the Discord role named like the config rank (choices come from `config.json` ranks;
  matched case-insensitively, ignoring bot-managed roles; **created with no permissions if
  missing**) and removes any other rank role, so ranks stay exclusive. `user` defaults to whoever
  opened the rank request / application channel. Roles are found by name, so staff can recolour
  or reorder them freely — but renaming one breaks the match (a new one would be created).
  It also gives the **Clan Member** role (`CLAN_MEMBER_ROLE_NAME`, same find-or-create-by-name
  rule) that every ranked member holds. To backfill members ranked some other way:
  `POST /api/discord/applications?action=sync-clan-member[&dryRun=1]` adds it to everyone with a
  rank role (batched at 40 under the 50-subrequest cap — re-run until `remaining: 0`; never
  removes it; listing members needs the bot's Server Members intent).
- **Slash commands** (staff, in any channel under the applications category, incl. old Tickets
  v2 ones): `/application add <user>`, `/application remove <user>` (not the applicant),
  `/application close` (no confirm; the button keeps one), and `/application rank` (above). Grouped under `/application` because
  Tickets v2 already owns `/add`, `/remove`, `/close`. Guild-scoped; (re)register after changing
  `COMMANDS` with `POST /api/discord/applications?action=commands`.
- **No storage:** the channel is the record. The channel topic (`Application from <@id>`)
  marks the applicant (one open application per user; older Tickets v2 channels are detected
  by their member overwrite instead). Custom ids carry the applicant id.
- **Calculator link:** `?app=<token>` where token = base64url JSON `{c: channel, u: user,
  r: form RSN, e: expiry}` + HMAC (`token.ts`), key derived from `DISCORD_SYNC_SECRET` (no extra
  secret). 30-day TTL. The page reads the payload to pre-fill the RSN (`link.ts`, no secret).
  `/api/rank/submit` verifies it, refuses closed applications (channel left the category),
  **re-fetches Temple and re-scores server-side** (never trusts the browser's score), and posts
  an embed splitting *Verified by TempleOSRS* from *Self-claimed — needs proof*, flagging an
  RSN that differs from the form.
- **Setup (one-off, after deploy):** set the Interactions Endpoint URL to
  `https://feprestige.com/api/discord/interactions` (developer portal → General Information;
  Discord sends a signed PING to verify it). Post the panel with
  `POST /api/discord/applications?action=panel` (bearer `DISCORD_SYNC_SECRET`); re-run with
  `&messageId=<id>` to edit its text in place. The bot needs Manage Channels + Manage Roles
  (it currently has Administrator).

## Conventions & gotchas (already solved — don't relearn the hard way)

- **Worker size limit is 3 MiB compressed (Cloudflare free tier).** The Studio must load
  **client-only** (`dynamic(..., { ssr: false })`) and the Studio route's server `layout.tsx`
  must **inline** `metadata`/`viewport` rather than re-export them from `next-sanity/studio`
  — otherwise the whole `sanity` lib gets dragged into the server bundle (was 4.9 MiB; now
  ~1.2 MiB). Keep it that way.
- **Next 16:** `params` is a Promise (`await params`); `revalidateTag(tag, profile)` takes
  two args (we use `"max"`).
- **Build resilience:** `sanityFetch` returns a `fallback` and `createClient` uses a
  `"placeholder"` projectId when `isSanityConfigured` is false, so the app builds/renders
  (empty state) even without Sanity connected.
- **Build-time vs runtime env (Cloudflare):** `.env.local` + `NEXT_PUBLIC_*` are available
  during `next build` (inlined); **wrangler secrets** (`DISCORD_BOT_TOKEN`,
  `DISCORD_SYNC_SECRET`, `SANITY_REVALIDATE_SECRET`) are **runtime-only** and *absent* at
  build. Never gate prerendered UI (nav, SSG pages) on a secret — it gets baked out. Bug hit
  once: the Drops nav tab was gated on `DISCORD_BOT_TOKEN` and vanished; it now gates on
  `NEXT_PUBLIC_DROPS_CDN_BASE` (build-time). Runtime code (route handlers, `after()` on
  revalidation) can still read secrets from `process.env`.
- **Stale fetch-cache bakes into a deploy:** `next build` reuses `.next/cache/fetch-cache`,
  so a rebuild can prerender **stale Sanity data** — a deleted page reappears, or a new
  page/tab is missing. If content looks wrong after a deploy, do a **clean build** (wipe
  `.next`, or `npm run build` fresh) then `npm run deploy`. See `DEPLOYMENT.md`.
- **`.env*` files are permission-blocked** from Read/Edit/Bash in this environment — ask
  the user to edit `.env.local`; don't try to read or write it.
- **Local build fetch fails behind the corporate proxy:** Node's `fetch`/undici ignores
  `HTTPS_PROXY`, so build-time Sanity fetches time out on this machine (`curl` works because
  it honors the proxy). This is a local-network wrinkle only — it works on Cloudflare. On Node
  24+ the fix is just `NODE_USE_ENV_PROXY=1 npm run build` (built-in env-proxy support) — no
  undici dispatcher code needed. Verified working for a full build + `opennextjs-cloudflare build`.
- `@/*` maps to `./src/*` — the `sanity/` dir lives at `src/sanity`, not the repo root.

## Commands

- `npm run dev` — site + Studio at `/admin`
- `npm run build` / `npm run lint` — verify
- `npm run preview` / `npm run deploy` — OpenNext build → Cloudflare (preview / deploy).
  **Deploys must come from pushed `main`:** `predeploy` runs `scripts/check-deploy.mjs`, which
  aborts unless on `main`, the tree is clean (incl. untracked), and HEAD == freshly-fetched
  `origin/main`. So: commit → push → deploy. Emergency override: `SKIP_DEPLOY_CHECK=1`.
  From the Mac, prefix with `NODE_USE_ENV_PROXY=1` (corporate proxy).
- `npm run typegen` — optional Sanity TypeGen for exact content types

## Status

Built: Discord-native team competitions with a rotating bounty (see "Discord events").
Planned (design only, not built): the automated **bingo engine** — a *separate* Cloudflare
Worker at `feprestige.com/events/*`, Discord OAuth, Durable Object per event, SSE live board,
Dink webhook ingest — designed to reuse the competition model. See `EVENTS.md`.
**Route clash to resolve before building it:** the competition pages already live at
`/events/<slug>` on this Worker, so the engine's Workers Route must be narrower (e.g.
`/events/ingest/*`, `/events/api/*`) or take those pages over.

Scaffold complete and verified (build/lint clean, worker ~1.2 MiB). Project id is wired.
Not yet done: seed content in the Studio (Site Settings + a home page), add CORS origins in
Sanity for the prod URL, first deploy to Cloudflare, and the ownership-transfer handoff. See
`README.md` for the handoff checklist and deploy steps.
