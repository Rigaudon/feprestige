"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { rankingConfig as config } from "@/ranking/config";
import { score, type AchievementResult } from "@/ranking/engine";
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
  // A shared link (?rsn=Name) pre-fills and looks up on load.
  const initialRsn = useSearchParams().get("rsn") ?? "";
  const [rsnInput, setRsnInput] = useState(initialRsn);
  const [player, setPlayer] = useState<PlayerData | null>(null);
  const [loading, setLoading] = useState(Boolean(initialRsn));
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<Set<string>>(new Set());

  const result = useMemo(
    () => score(config, player, claimed),
    [player, claimed],
  );
  const byKey = useMemo(
    () => new Map(result.achievements.map((a) => [a.def.key, a])),
    [result],
  );
  const abbr = config.points_abbr ?? "points";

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
      {/* ── Result ─────────────────────────────────────────────── */}
      <section className="rounded-2xl border border-border bg-surface/70 p-6 sm:p-8">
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
            {rows.length > 0 ? (
              <ul className="grid gap-x-8 sm:grid-cols-2">
                {rows.map((a) => (
                  <AchievementRow
                    key={a.key}
                    result={byKey.get(a.key)!}
                    claimed={claimed.has(a.key)}
                    onToggle={() => toggle(a.key)}
                  />
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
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
  const locked = detected === true;
  const icon = iconSrc(def);
  return (
    <li className="border-b border-border">
      <label
        className={`flex items-center gap-3 py-3 ${locked ? "cursor-default" : "cursor-pointer"}`}
        title={def.description}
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
        <span className={`flex-1 ${earned ? "text-fg" : "text-fg-muted"}`}>
          {def.name}
          {locked ? (
            <span className="ml-2 rounded bg-accent/15 px-1.5 py-0.5 align-middle font-mono text-[10px] uppercase tracking-wider text-accent-strong">
              Temple
            </span>
          ) : null}
          {earned && !counted ? (
            <span className="ml-2 align-middle text-xs text-fg-subtle">
              (higher tier counts)
            </span>
          ) : null}
        </span>
        <span
          className={`text-sm ${counted ? "text-accent-strong" : "text-fg-subtle"}`}
        >
          +{fmt(def.points)}
        </span>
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
