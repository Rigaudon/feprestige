"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { CompetitionInfo, LiveBoard } from "@/discord/events/competition/public";

// The live half of /events/<slug>. The page around it is static (built at deploy); this
// polls /api/competition/live for team points + the current bounty — every
// minute while the tab is visible, and right after each bounty rotation — and
// ticks the countdowns locally every second.

const POLL_MS = 60_000;
const MEDALS = ["🥇", "🥈", "🥉"];

// A once-a-second clock. null while prerendering/hydrating, so the static HTML
// never contains a time that's wrong by the time it's served.
function subscribeClock(onTick: () => void) {
  const t = setInterval(onTick, 1000);
  return () => clearInterval(t);
}
const clockSnapshot = () => Math.floor(Date.now() / 1000) * 1000;
const useNow = () => useSyncExternalStore(subscribeClock, clockSnapshot, () => null);

/** "8d 15h 32m 10s", dropping leading zero units. */
function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [d && `${d}d`, (d || h) && `${h}h`, (d || h || m) && `${m}m`, `${s % 60}s`];
  return parts.filter(Boolean).join(" ");
}

/** "3 hours", "90 minutes". */
const every = (minutes: number) =>
  minutes % 60 === 0
    ? minutes === 60 ? "hour" : `${minutes / 60} hours`
    : `${minutes} minutes`;

/** "Sat, Dec 26, 8:00 AM" in the viewer's time zone (only called after mount). */
const localTime = (ms: number, zone = false) =>
  new Date(ms).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(zone ? { timeZoneName: "short" } : {}),
  });

async function fetchBoard(id: string): Promise<LiveBoard> {
  const res = await fetch(`/api/competition/live?event=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as LiveBoard;
}

function useLiveBoard(info: CompetitionInfo) {
  const [board, setBoard] = useState<LiveBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const lastFetch = useRef(0);
  const seq = useRef(0);

  // State is only set in the promise callbacks, and only by the newest request
  // (a slow older response can't overwrite a fresher one).
  const load = useCallback(() => {
    lastFetch.current = Date.now();
    const n = ++seq.current;
    fetchBoard(info.id).then(
      (b) => {
        if (n !== seq.current) return;
        setBoard(b);
        setFailed(false);
      },
      () => {
        if (n === seq.current) setFailed(true);
      },
    );
  }, [info.id]);

  // First load + poll while visible; catch up as soon as a hidden tab returns.
  useEffect(() => {
    load();
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetch.current > 15_000) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Refetch just after the next boundary (start, bounty rotation, end) so the
  // new bounty shows up on time rather than up to a minute late.
  const bountyTo = board?.bounty?.to;
  useEffect(() => {
    const now = Date.now();
    const next = [info.start, bountyTo, info.end].filter((t): t is number => !!t && t > now);
    if (!next.length) return;
    const delay = Math.min(...next) - now + 1500;
    if (delay > 6 * 3_600_000) return; // far off — the regular poll gets there first
    const t = setTimeout(load, delay);
    return () => clearTimeout(t);
  }, [info.start, info.end, bountyTo, load]);

  return { board, failed };
}

/**
 * An OSRS Wiki icon at its natural size, capped by `box` (which also keeps
 * names aligned if an image is missing — it just leaves the box empty).
 */
function WikiIcon({ src, box }: { src: string; box: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center ${box}`}>
      {failed ? null : (
        <Image
          src={src}
          alt=""
          width={32}
          height={32}
          unoptimized
          onError={() => setFailed(true)}
          className="h-auto max-h-full w-auto max-w-full object-contain"
        />
      )}
    </span>
  );
}

const card = "rounded-xl border border-border bg-surface p-6";
const eyebrow = "mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-fg-subtle";

export function CompetitionLive({ info, teamCount }: { info: CompetitionInfo; teamCount: number }) {
  const now = useNow();
  const { board, failed } = useLiveBoard(info);
  const [query, setQuery] = useState("");

  const phase = now === null ? null : now < info.start ? "before" : now < info.end ? "running" : "ended";
  const bounty = board?.bounty && now !== null && now < board.bounty.to ? board.bounty : null;
  const bountyKeys = useMemo(
    () => new Set(bounty ? [bounty.raid?.key, ...bounty.bosses.map((b) => b.key)].filter(Boolean) : []),
    [bounty],
  );

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return info.entries;
    return info.entries
      .map((e) =>
        e.name.toLowerCase().includes(q) ? e : { ...e, items: e.items.filter((i) => i.name.toLowerCase().includes(q)) },
      )
      .filter((e) => e.items.length);
  }, [info.entries, query]);

  const top = Math.max(1, ...(board?.teams.map((t) => t.points) ?? [0]));
  const entryIcon = useMemo(() => new Map(info.entries.map((e) => [e.key, e.icon])), [info.entries]);

  return (
    <div className="mx-auto max-w-6xl space-y-12 px-6 py-12 lg:px-10">
      {/* Time left + current bounty */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <p className={eyebrow}>
            {phase === "before" ? "Starts in" : phase === "ended" ? "Event" : "Time left"}
          </p>
          <p className="font-display text-4xl font-bold tabular-nums tracking-tight text-fg">
            {now === null
              ? "—"
              : phase === "before"
                ? duration(info.start - now)
                : phase === "running"
                  ? duration(info.end - now)
                  : "Ended"}
          </p>
          {now !== null ? (
            <p className="mt-3 text-sm text-fg-muted">
              {localTime(info.start)} → {localTime(info.end, true)}
            </p>
          ) : null}
        </section>

        {info.bounty ? (
          <section className={`${card} ${bounty ? "border-accent/50" : ""}`}>
            <p className={eyebrow}>🎯 Current bounty · ×{info.bounty.multiplier} points</p>
            {bounty ? (
              <>
                <ul className="flex flex-wrap gap-2">
                  {[...(bounty.raid ? [bounty.raid] : []), ...bounty.bosses].map((t) => (
                    <li
                      key={t.key}
                      className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 py-1.5 pl-2 pr-3 font-display text-sm font-semibold text-fg"
                    >
                      {entryIcon.get(t.key) ? <WikiIcon src={entryIcon.get(t.key)!} box="h-5 w-5" /> : null}
                      {t.name}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-sm text-fg-muted">
                  {bounty.to < info.end ? "Next bounty in " : "Last bounty — runs to the end, "}
                  <span className="font-semibold tabular-nums text-fg">{duration(bounty.to - now!)}</span>
                </p>
              </>
            ) : (
              <p className="text-sm text-fg-muted">
                {phase === "before"
                  ? `Revealed when the event starts, then a new raid + bosses every ${every(info.bounty.everyMinutes)}.`
                  : phase === "ended"
                    ? "The event is over."
                    : failed
                      ? "Couldn't load the bounty — retrying."
                      : "Loading…"}
              </p>
            )}
          </section>
        ) : null}
      </div>

      {/* Team points */}
      <section>
        <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="font-display text-2xl font-bold uppercase tracking-tight text-fg">Team points</h2>
          <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-fg-subtle">
            <span className={`inline-block h-2 w-2 rounded-full ${failed ? "bg-red-500" : "bg-emerald-500"}`} />
            {failed
              ? "Couldn't refresh — retrying"
              : board && now !== null
                ? `Live · updated ${duration(now - board.at)} ago`
                : "Loading…"}
          </span>
        </div>
        <ol className="space-y-3">
          {board
            ? board.teams.map((t, n) => (
                <li key={t.key} className={`${card} relative overflow-hidden py-5`}>
                  <div
                    className="absolute inset-y-0 left-0 bg-accent/10 transition-[width] duration-700"
                    style={{ width: `${Math.max(0, (t.points / top) * 100)}%` }}
                  />
                  <div className="relative flex items-center gap-4">
                    <span className="w-8 text-center font-display text-xl">
                      {t.points > 0 ? (MEDALS[n] ?? `#${n + 1}`) : "▫️"}
                    </span>
                    <span className="flex-1 font-display text-lg font-semibold text-fg">{t.name}</span>
                    <span className="text-right">
                      <span className="block font-display text-3xl font-bold tabular-nums text-fg">{t.points}</span>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-fg-subtle">
                        {t.drops} drop{t.drops === 1 ? "" : "s"}
                      </span>
                    </span>
                  </div>
                </li>
              ))
            : Array.from({ length: teamCount }, (_, n) => (
                <li key={n} className={`${card} h-[86px] animate-pulse`} />
              ))}
        </ol>
        {board && board.pending > 0 ? (
          <p className="mt-3 text-sm text-fg-subtle">
            {board.pending} drop{board.pending === 1 ? "" : "s"} awaiting review — counted once approved.
          </p>
        ) : null}
      </section>

      {/* Drop list */}
      <section>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-display text-2xl font-bold uppercase tracking-tight text-fg">
            Drops &amp; points
          </h2>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bosses or items…"
            className="w-full max-w-xs rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle outline-none transition-colors focus:border-accent"
          />
        </div>
        <p className="mb-6 max-w-3xl text-sm leading-relaxed text-fg-muted">
          {info.bounty
            ? `🎯 Bounty drops score ×${info.bounty.multiplier} (the boosted value is shown while it's active). `
            : ""}
          {info.groupBonus > 0
            ? `👥 Group drops — with at least one other clan member — get +${Math.round(info.groupBonus * 100)}% of the base points${info.bounty ? `, added on top of the bounty (both = ×${info.bounty.multiplier + info.groupBonus})` : ""}.`
            : ""}
        </p>
        {entries.length === 0 ? (
          <p className="text-sm text-fg-subtle">Nothing matches “{query}”.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((e) => {
              const hot = bountyKeys.has(e.key);
              return (
                <div
                  key={e.key}
                  className={`rounded-xl border bg-surface p-4 ${hot ? "border-accent/60 shadow-[0_0_24px_-8px] shadow-accent/50" : "border-border"}`}
                >
                  <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide text-fg">
                    <WikiIcon src={e.icon} box="h-6 w-6" />
                    {hot ? <span title="In the current bounty">🎯</span> : null}
                    {e.name}
                    {e.kind === "raid" ? (
                      <span className="ml-auto font-mono text-[10px] text-fg-subtle">RAID</span>
                    ) : null}
                  </h3>
                  <ul className="space-y-0.5 text-sm">
                    {e.items.map((i) => (
                      <li key={i.key} className="flex items-center gap-2">
                        <WikiIcon src={i.icon} box="h-7 w-7" />
                        <span className="flex-1 text-fg-muted">{i.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {hot ? (
                            <>
                              <s className="mr-1.5 text-fg-subtle">{i.points}</s>
                              <span className="font-semibold text-accent-strong">{i.bountyPoints}</span>
                            </>
                          ) : (
                            <span className="font-semibold text-fg">{i.points}</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
