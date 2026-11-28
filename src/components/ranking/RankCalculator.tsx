"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { readLinkPayload } from "@/discord/applications/link";
import { decodeClaims, encodeClaims } from "@/ranking/claims";
import { rankingConfig as config } from "@/ranking/config";
import {
  score,
  type AchievementResult,
  type RequirementResult,
  type ScoreResult,
} from "@/ranking/engine";
import {
  requiredSlots,
  type AchievementDef,
  type PlayerData,
} from "@/ranking/types";

const GAME_MODES: Record<number, string> = {
  0: "Main",
  1: "Ironman",
  2: "Ultimate Ironman",
  3: "Hardcore Ironman",
};

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "unknown";

const itemIconUrl = (id: number) =>
  `https://static.runelite.net/cache/item/icon/${id}.png`;

/** icon_url, else icon_item_id, else the (first) collection-log slot's item. */
const iconSrc = (a: {
  icon_url?: string;
  icon_item_id?: number;
  verification?: AchievementDef["verification"];
}) => {
  if (a.icon_url) return a.icon_url;
  const id =
    a.icon_item_id ??
    (a.verification?.type === "collection_item"
      ? requiredSlots(a.verification)[0]?.item_id
      : undefined);
  return id ? itemIconUrl(id) : undefined;
};

// Exclusive groups made only of manual achievements (e.g. CA tiers) are a
// single choice, so they render as a dropdown instead of checkboxes.
const selectGroups = (() => {
  const groups = new Map<string, AchievementDef[]>();
  for (const a of config.achievements) {
    if (a.enabled === false || !a.exclusive_group) continue;
    groups.set(a.exclusive_group, [
      ...(groups.get(a.exclusive_group) ?? []),
      a,
    ]);
  }
  return new Map(
    [...groups].filter(([, items]) =>
      items.every((a) => a.verification.type === "manual"),
    ),
  );
})();

export function RankCalculator() {
  // A shared link (?rsn=Name) pre-fills and looks up on load. A Discord
  // application / rank-request link (?app=<token>) also carries an RSN hint.
  const params = useSearchParams();
  const appToken = params.get("app");
  const application = useMemo(
    () => (appToken ? readLinkPayload(appToken) : null),
    [appToken],
  );
  const initialRsn = params.get("rsn") || application?.r || "";
  const noun = application?.k === "rank" ? "rank request" : "application";
  const [rsnInput, setRsnInput] = useState(initialRsn);
  const [player, setPlayer] = useState<PlayerData | null>(null);
  const [loading, setLoading] = useState(Boolean(initialRsn));
  const [error, setError] = useState<string | null>(null);
  // ?c=<codes> pre-ticks items (src/ranking/claims.ts), so a result can be
  // shared as a link — the Discord post links here.
  const [claimed, setClaimed] = useState<Set<string>>(() => decodeClaims(params));
  // Keep ?c in the URL as boxes are ticked (no navigation).
  useEffect(() => {
    const url = new URL(window.location.href);
    const value = encodeClaims(claimed);
    if ((url.searchParams.get("c") ?? "") === value && !url.searchParams.has("claimed")) {
      return;
    }
    url.searchParams.delete("claimed"); // older long form
    if (value) url.searchParams.set("c", value);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }, [claimed]);

  const result = useMemo(
    () => score(config, player, claimed),
    [player, claimed],
  );
  const byKey = useMemo(
    () => new Map(result.achievements.map((a) => [a.def.key, a])),
    [result],
  );
  const abbr = config.points_abbr ?? "points";

  // Compact sticky bar: shown once the full result card scrolls out of view.
  // On mobile the site header is sticky too, so the bar sits just below it;
  // its height is measured rather than hardcoded.
  const cardRef = useRef<HTMLElement>(null);
  const [pinned, setPinned] = useState(false);
  const [barTop, setBarTop] = useState(0);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const header = document.querySelector<HTMLElement>("[data-site-header]");
    let observer: IntersectionObserver | undefined;
    const setup = () => {
      const offset =
        header && getComputedStyle(header).display !== "none"
          ? header.offsetHeight
          : 0;
      setBarTop(offset);
      observer?.disconnect();
      observer = new IntersectionObserver(
        ([entry]) =>
          setPinned(
            !entry.isIntersecting && entry.boundingClientRect.top < offset,
          ),
        { rootMargin: `-${offset}px 0px 0px 0px` },
      );
      observer.observe(card);
    };
    const frame = requestAnimationFrame(setup);
    window.addEventListener("resize", setup);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", setup);
      observer?.disconnect();
    };
  }, []);

  // Fetches and applies a lookup; state is only set in promise callbacks, so
  // this is safe to start from an effect.
  const runLookup = (rsn: string) =>
    fetchPlayer(rsn)
      .then((data) => {
        setPlayer(data);
        setError(null);
        // Shareable: keep the name in the URL without a navigation.
        const url = new URL(window.location.href);
        url.searchParams.set("rsn", data.rsn);
        window.history.replaceState(null, "", url);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : String(err)),
      )
      .finally(() => setLoading(false));

  function lookup(rsn: string) {
    if (!rsn.trim()) return;
    setLoading(true);
    setError(null);
    void runLookup(rsn);
  }

  useEffect(() => {
    if (initialRsn) void runLookup(initialRsn);
    // Only on mount; later lookups come from the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (key: string) =>
    setClaimed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const chooseInGroup = (group: string, key: string) =>
    setClaimed((prev) => {
      const next = new Set(prev);
      for (const a of selectGroups.get(group) ?? []) next.delete(a.key);
      if (key) next.add(key);
      return next;
    });

  const metricLine = player
    ? (
        [
          ["EHP", player.metrics.ehp],
          ["EHB", player.metrics.ehb],
          ["EHC", player.metrics.ehc],
        ] as const
      )
        .filter(([, v]) => v !== undefined)
        .map(([label, v]) => `${label} ${fmt(v!)}`)
        .join(" · ")
    : null;

  return (
    <div className="space-y-12">
      {appToken ? (
        <div
          role="note"
          className="rounded-xl border border-accent/50 bg-accent/10 px-5 py-4 text-sm text-fg-muted"
        >
          <span className="font-display font-semibold uppercase tracking-wide text-accent-strong">
            {application?.k === "rank" ? "Rank request" : "Clan application"}
          </span>{" "}
          — check your stats pulled through, tick anything TempleOSRS can&apos;t
          verify, then press{" "}
          <a href="#submit-application" className="text-accent-strong underline-offset-2 hover:underline">
            Send to my {noun}
          </a>{" "}
          at the bottom. Be ready to show screenshots of anything you tick.
        </div>
      ) : null}

      <CompactRankBar
        result={result}
        abbr={abbr}
        showRequirements={Boolean(player)}
        pinned={pinned}
        top={barTop}
      />

      {/* ── Result ─────────────────────────────────────────────── */}
      <section
        ref={cardRef}
        className="rounded-2xl border border-border bg-surface/70 p-6 sm:p-8"
      >
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-fg-subtle">
          {player ? `Where ${player.rsn} would start` : "Where you would start"}
        </p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            {iconSrc(result.rank) ? (
              <Icon src={iconSrc(result.rank)!} size={36} />
            ) : null}
            <h2 className="font-display text-3xl font-bold uppercase tracking-tight text-fg">
              {result.rank.name}
            </h2>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-right">
            {metricLine ? (
              <span className="text-sm text-fg-subtle">{metricLine}</span>
            ) : null}
            <span className="text-2xl font-semibold text-accent-strong">
              {fmt(result.total, 2)} {abbr}
            </span>
          </div>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent to-accent-hot transition-[width] duration-500"
            style={{ width: `${result.progress}%` }}
          />
        </div>
        <p className="mt-3 text-sm text-fg-muted">
          {result.next ? (
            <>
              {result.pointsToNext > 0
                ? `${fmt(result.pointsToNext, 2)} ${abbr} to ${result.next.name}.`
                : `Enough ${abbr} for ${result.next.name}.`}
              {result.missingRequirement ? (
                <>
                  {" "}
                  Needs{" "}
                  {result.missingRequirement.map((a) => a.name).join(" or ")}.
                </>
              ) : null}
            </>
          ) : (
            "Top rank reached."
          )}
        </p>

        {result.requirements.length > 0 ? (
          result.requirementsMet ? (
            <p className="mt-2 text-sm text-accent-strong">
              Meets all minimum requirements.
            </p>
          ) : player ? (
            <RequirementsAlert requirements={result.requirements} />
          ) : (
            <p className="mt-2 text-sm text-fg-muted">
              Minimum requirements:{" "}
              {result.requirements.filter((r) => r.met).length}/
              {result.requirements.length} met.
            </p>
          )
        ) : null}

        <dl className="mt-6 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {result.sources.map((s) => (
            <Stat
              key={s.def.key}
              label={`${s.def.name}${s.value !== null ? ` (${fmt(s.value)})` : ""}`}
              value={`${fmt(s.points, 2)} ${abbr}`}
            />
          ))}
          <Stat
            label="Achievements"
            value={`${fmt(result.achievementPoints)} ${abbr}`}
          />
        </dl>
      </section>

      {/* ── Lookup ─────────────────────────────────────────────── */}
      <section>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void lookup(rsnInput);
          }}
        >
          <label className="flex min-w-60 flex-1 flex-col gap-2 text-sm text-fg-muted">
            RSN
            <input
              value={rsnInput}
              onChange={(e) => setRsnInput(e.target.value)}
              maxLength={12}
              placeholder="Your RuneScape name"
              className="rounded-lg border border-border bg-surface px-4 py-3 text-base text-fg outline-none placeholder:text-fg-subtle focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={loading || !rsnInput.trim()}
            className="rounded-lg border border-accent/60 bg-accent/15 px-5 py-3 text-sm font-semibold text-accent-strong transition hover:bg-accent/25 disabled:opacity-50"
          >
            {loading ? "Looking up…" : "Look up"}
          </button>
        </form>
        <div className="mt-3 space-y-1 text-sm">
          {error ? <p className="text-accent-hot">{error}</p> : null}
          {player ? (
            <p className="text-fg-subtle">
              {GAME_MODES[player.gameMode] ?? "Unknown account type"} ·
              TempleOSRS stats as of {fmtDate(player.statsAsOf)}
              {player.clog
                ? ` · collection log as of ${fmtDate(player.clog.asOf)}`
                : ""}
            </p>
          ) : (
            <p className="text-fg-subtle">
              Pulls your stats and collection log from TempleOSRS. Items it can
              verify are ticked automatically; tick the rest yourself.
            </p>
          )}
          {player && !player.clog ? (
            <p className="text-fg-muted">
              Couldn&apos;t load your collection log from TempleOSRS
              {player.clogError ? ` (${player.clogError})` : ""}. Tick
              collection log items yourself, or try again shortly. If it
              hasn&apos;t been synced, turn on collection log sync in the
              TempleOSRS RuneLite plugin.
            </p>
          ) : null}
        </div>
      </section>

      {/* ── Minimum requirements (pass/fail, no points) ───────── */}
      {result.requirements.length > 0 ? (
        <section id="requirements" className="scroll-mt-6">
          <h3 className="mb-1 text-sm font-semibold uppercase tracking-wider text-fg-muted">
            Minimum Requirements
          </h3>
          <p className="mb-3 text-sm text-fg-subtle">
            Needed to join. These aren&apos;t worth points.
          </p>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {result.requirements.map((r) => (
              <RequirementRow
                key={r.def.key}
                result={r}
                level={skillLevel(r, player)}
                claimed={claimed.has(r.def.key)}
                onToggle={() => toggle(r.def.key)}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {/* ── Achievements by category ──────────────────────────── */}
      {config.categories.map((category) => {
        const items = config.achievements.filter(
          (a) => a.category === category.key && a.enabled !== false,
        );
        if (items.length === 0) return null;
        const groupsHere = [
          ...new Set(
            items.flatMap((a) =>
              a.exclusive_group && selectGroups.has(a.exclusive_group)
                ? [a.exclusive_group]
                : [],
            ),
          ),
        ];
        const rows = items.filter(
          (a) => !a.exclusive_group || !selectGroups.has(a.exclusive_group),
        );
        return (
          <section key={category.key}>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-fg-muted">
              {category.name}
            </h3>
            {groupsHere.map((group) => {
              const options = [...selectGroups.get(group)!].sort(
                (a, b) => a.tier! - b.tier!,
              );
              const selected = options.find((a) => claimed.has(a.key));
              // Selected tier's icon; the lowest tier's, dimmed, for "None".
              const icon = iconSrc(selected ?? options[0]);
              return (
                <div key={group} className="mb-3 flex items-center gap-3">
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center ${selected ? "" : "opacity-40 grayscale"}`}
                  >
                    {icon ? <Icon key={icon} src={icon} size={28} /> : null}
                  </span>
                  <select
                    value={selected?.key ?? ""}
                    onChange={(e) => chooseInGroup(group, e.target.value)}
                    className="w-full max-w-sm rounded-lg border border-border bg-surface px-4 py-3 text-fg outline-none focus:border-accent"
                  >
                    <option value="">None</option>
                    {options.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.name} (+{fmt(a.points)})
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
            {(category.sections?.length
              ? category.sections.map((s) => ({
                  ...s,
                  rows: rows.filter((a) => a.section === s.key),
                }))
              : [{ key: "", name: "", rows }]
            ).map((s) =>
              s.rows.length > 0 ? (
                <div key={s.key} className={s.name ? "mb-5 last:mb-0" : ""}>
                  {s.name ? (
                    <h4 className="mb-1 border-b border-border pb-1 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                      {s.name}
                    </h4>
                  ) : null}
                  <ul className="grid gap-x-8 sm:grid-cols-2">
                    {s.rows.map((a) => (
                      <AchievementRow
                        key={a.key}
                        result={byKey.get(a.key)!}
                        claimed={claimed.has(a.key)}
                        onToggle={() => toggle(a.key)}
                      />
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </section>
        );
      })}

      {appToken ? (
        <SubmitApplication
          token={appToken}
          invalid={!application}
          noun={noun}
          player={player}
          claimed={claimed}
        />
      ) : null}
    </div>
  );
}

/**
 * Sends the result to the member's Discord application / rank-request channel. The server
 * re-fetches Temple and re-scores (it doesn't trust this page's numbers); we
 * only send the RSN and the keys of what was ticked.
 */
function SubmitApplication({
  token,
  invalid,
  noun,
  player,
  claimed,
}: {
  token: string;
  invalid: boolean;
  /** "application" or "rank request". */
  noun: string;
  player: PlayerData | null;
  claimed: ReadonlySet<string>;
}) {
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; rank: string; signature: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  // What would be sent now; after a successful send the button only comes
  // back if this changes (or the send failed).
  const signature = player ? `${player.rsn}|${[...claimed].sort().join(",")}` : "";
  const changedSinceSent = state.kind === "sent" && state.signature !== signature;

  async function send() {
    if (!player) return;
    const sending = signature;
    setState({ kind: "sending" });
    try {
      const res = await fetch("/api/rank/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, rsn: player.rsn, claimed: [...claimed] }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        rank?: string;
      };
      if (!res.ok) throw new Error(body.message || `Failed (HTTP ${res.status}).`);
      setState({ kind: "sent", rank: body.rank ?? "", signature: sending });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  // Expiry/signature are checked by the server, which explains on send.
  const blocked = invalid
    ? "This link looks broken. Use the link from your channel in Discord."
    : null;

  return (
    <section
      id="submit-application"
      className="scroll-mt-24 rounded-2xl border border-accent/50 bg-accent/10 p-6"
    >
      <h3 className="font-display text-lg font-bold uppercase tracking-tight text-fg">
        Send to my {noun}
      </h3>
      <p className="mt-1 text-sm text-fg-muted">
        Posts your rank, points and ticked items to your {noun} channel for staff
        to review.
      </p>
      {blocked ? (
        <p className="mt-3 text-sm text-accent-hot">{blocked}</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {state.kind !== "sent" || changedSinceSent ? (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!player || state.kind === "sending"}
              className="rounded-lg border border-accent/60 bg-accent/20 px-5 py-3 text-sm font-semibold text-accent-strong transition hover:bg-accent/30 disabled:opacity-50"
            >
              {state.kind === "sending"
                ? "Sending…"
                : state.kind === "error"
                  ? "Try again"
                  : changedSinceSent
                    ? "Send updated result"
                    : `Send to my ${noun}`}
            </button>
          ) : null}
          <span className="text-sm">
            {!player ? (
              <span className="text-fg-subtle">Look up your RSN first.</span>
            ) : changedSinceSent ? (
              <span className="text-fg-muted">
                You&apos;ve changed things since sending.
              </span>
            ) : state.kind === "sent" ? (
              <span className="text-accent-strong">
                Sent{state.rank ? ` (${state.rank})` : ""} — check your {noun} channel in Discord.
              </span>
            ) : state.kind === "error" ? (
              <span className="text-accent-hot">{state.message}</span>
            ) : null}
          </span>
        </div>
      )}
    </section>
  );
}

async function fetchPlayer(rsn: string): Promise<PlayerData> {
  const res = await fetch(
    `/api/rank/lookup?rsn=${encodeURIComponent(rsn.trim())}`,
  );
  // Tolerate a non-JSON reply (e.g. a host or proxy error page) so visitors see
  // a readable message rather than a JSON parse error.
  const text = await res.text();
  let body: { message?: string } | PlayerData;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(
      `The lookup service returned an unexpected response (HTTP ${res.status}). Try again in a minute.`,
    );
  }
  if (!res.ok) {
    throw new Error(("message" in body && body.message) || "Lookup failed.");
  }
  return body as PlayerData;
}

/**
 * Slim fixed bar mirroring the result card (rank, progress, points) while the
 * card itself is scrolled out of view. Sits to the right of the desktop
 * sidebar; `top` clears the sticky mobile header.
 */
function CompactRankBar({
  result,
  abbr,
  showRequirements,
  pinned,
  top,
}: {
  result: ScoreResult;
  abbr: string;
  showRequirements: boolean;
  pinned: boolean;
  top: number;
}) {
  const icon = iconSrc(result.rank);
  const met = result.requirements.filter((r) => r.met).length;
  return (
    <div
      aria-hidden={!pinned}
      inert={!pinned}
      style={{ top }}
      className={`fixed inset-x-0 z-30 border-b border-border bg-surface/85 backdrop-blur-xl transition duration-300 lg:left-64 ${
        pinned
          ? "translate-y-0 opacity-100"
          : "pointer-events-none -translate-y-full opacity-0"
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-2 lg:px-10">
        {icon ? <Icon src={icon} size={22} /> : null}
        <span className="font-display text-base font-bold uppercase tracking-tight text-fg">
          {result.rank.name}
        </span>
        <div className="min-w-0 flex-1">
          <div className="h-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-gradient-to-r from-accent to-accent-hot transition-[width] duration-500"
              style={{ width: `${result.progress}%` }}
            />
          </div>
          <p className="mt-1 truncate text-xs text-fg-subtle">
            {result.next
              ? result.pointsToNext > 0
                ? `${fmt(result.pointsToNext, 2)} ${abbr} to ${result.next.name}`
                : `Enough ${abbr} for ${result.next.name}`
              : "Top rank reached"}
          </p>
        </div>
        {showRequirements && !result.requirementsMet ? (
          <a
            href="#requirements"
            className="hidden shrink-0 rounded-full border border-accent-hot/50 bg-accent-hot/10 px-2.5 py-0.5 text-xs text-accent-hot sm:inline-block"
            title="Doesn't meet the minimum requirements yet"
          >
            Reqs {met}/{result.requirements.length}
          </a>
        ) : null}
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-accent-strong">
          {fmt(result.total, 2)} {abbr}
        </span>
      </div>
    </div>
  );
}

/**
 * Shown after a lookup when minimum requirements aren't all met. Separates
 * what the data shows is missing from what it couldn't check (manual items, or
 * a collection log Temple didn't return), which the visitor can tick.
 */
function RequirementsAlert({
  requirements,
}: {
  requirements: RequirementResult[];
}) {
  const unmet = requirements.filter((r) => !r.met);
  const missing = unmet.filter((r) => r.detected === false);
  const unchecked = unmet.filter((r) => r.detected === null);
  const names = (rs: RequirementResult[]) =>
    rs.map((r) => r.def.name).join(", ");
  return (
    <div
      role="alert"
      className="mt-4 rounded-xl border border-accent-hot/50 bg-accent-hot/10 px-4 py-3 text-sm text-fg-muted"
    >
      <p className="font-semibold text-accent-hot">
        Doesn&apos;t meet the minimum requirements yet (
        {requirements.length - unmet.length}/{requirements.length} met)
      </p>
      {missing.length > 0 ? (
        <p className="mt-1">
          <span className="text-fg">Missing:</span> {names(missing)}.
        </p>
      ) : null}
      {unchecked.length > 0 ? (
        <p className="mt-1">
          <span className="text-fg">Can&apos;t check automatically:</span>{" "}
          {names(unchecked)}. Tick these below if you have them.
        </p>
      ) : null}
      <a
        href="#requirements"
        className="mt-2 inline-block text-accent-strong underline-offset-2 hover:underline"
      >
        See minimum requirements ↓
      </a>
    </div>
  );
}

/** The player's level in a single-skill requirement, for display. */
function skillLevel(r: RequirementResult, player: PlayerData | null) {
  const v = r.def.verification;
  if (v.type !== "skill" || v.skills === "all" || v.skills.length !== 1) {
    return undefined;
  }
  return player?.skills[v.skills[0]];
}

function AchievementRow({
  result,
  claimed,
  onToggle,
}: {
  result: AchievementResult;
  claimed: boolean;
  onToggle: () => void;
}) {
  const { def, detected, earned, counted } = result;
  return (
    <CheckRow
      name={def.name}
      description={def.description}
      icon={iconSrc(def)}
      detected={detected}
      claimed={claimed}
      done={earned}
      onToggle={onToggle}
      note={earned && !counted ? "(higher tier counts)" : undefined}
      right={
        <span
          className={`text-sm ${counted ? "text-accent-strong" : "text-fg-subtle"}`}
        >
          +{fmt(def.points)}
        </span>
      }
    />
  );
}

function RequirementRow({
  result,
  level,
  claimed,
  onToggle,
}: {
  result: RequirementResult;
  level: number | undefined;
  claimed: boolean;
  onToggle: () => void;
}) {
  const { def, detected, met } = result;
  return (
    <CheckRow
      name={def.name}
      description={def.description}
      icon={iconSrc(def)}
      detected={detected}
      claimed={claimed}
      done={met}
      onToggle={onToggle}
      right={
        level !== undefined ? (
          <span
            className={`text-sm ${met ? "text-accent-strong" : "text-fg-subtle"}`}
          >
            Lvl {level}
          </span>
        ) : null
      }
    />
  );
}

/**
 * A checklist row. Items the data confirms (`detected === true`) are ticked
 * and locked with a Temple tag; everything else can be ticked by hand.
 */
function CheckRow({
  name,
  description,
  icon,
  detected,
  claimed,
  done,
  onToggle,
  note,
  right,
}: {
  name: string;
  description?: string;
  icon: string | undefined;
  detected: boolean | null;
  claimed: boolean;
  done: boolean;
  onToggle: () => void;
  note?: string;
  right?: React.ReactNode;
}) {
  const locked = detected === true;
  return (
    <li className="border-b border-border">
      <label
        className={`flex items-center gap-3 py-3 ${locked ? "cursor-default" : "cursor-pointer"}`}
        title={description}
      >
        <input
          type="checkbox"
          checked={locked || claimed}
          disabled={locked}
          onChange={onToggle}
          className="size-4 shrink-0 accent-[var(--color-accent)]"
        />
        <span className="flex size-8 shrink-0 items-center justify-center">
          {icon ? <Icon src={icon} size={28} /> : null}
        </span>
        <span className={`flex-1 ${done ? "text-fg" : "text-fg-muted"}`}>
          {name}
          {locked ? (
            <span className="ml-2 rounded bg-accent/15 px-1.5 py-0.5 align-middle font-mono text-[10px] uppercase tracking-wider text-accent-strong">
              Temple
            </span>
          ) : null}
          {note ? (
            <span className="ml-2 align-middle text-xs text-fg-subtle">
              {note}
            </span>
          ) : null}
        </span>
        {right}
      </label>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-2/60 px-3 py-2">
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="font-semibold text-fg">{value}</dd>
    </div>
  );
}

function Icon({ src, size }: { src: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      onError={() => setFailed(true)}
      className="object-contain [image-rendering:pixelated]"
    />
  );
}
