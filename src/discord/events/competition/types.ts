// Team drop competitions: players on Discord-role teams submit boss drops via
// a button + form, approvers accept/deny them, and a scoreboard message tracks
// team points, with a seeded rotating bounty for bonus points. Configured in
// ../registry.ts alongside the scheduled posts. See AGENTS.md → "Team competitions".

/**
 * A Discord role, either by id (a snowflake, robust to renames) or by name
 * (matched case-insensitively, ignoring bot-managed roles — easier to set up,
 * but renaming the role breaks the match).
 */
export type RoleRef = string;

export interface Team {
  /** Stable id stored with each submission. Don't change it mid-event. */
  key: string;
  /** Shown on the scoreboard. */
  name: string;
  /** Holding this role puts a member on this team. */
  role: RoleRef;
}

export interface Item {
  /** Stable id stored with each submission. Changing `points` re-scores retroactively. */
  key: string;
  name: string;
  points: number;
  /** OSRS Wiki file name for its icon, when it isn't "<name>.png" (see icons.ts). */
  icon?: string;
  /**
   * WOM boss keys this item drops from, when its entry groups several bosses
   * (e.g. each Dagannoth Kings ring names its king). Reference data for future
   * automatic matching (EVENTS.md); the bounty works on whole entries.
   */
  womKeys?: string[];
}

export interface Boss {
  key: string;
  name: string;
  /**
   * "raid" puts it in the Raids dropdown (when the list needs more than one).
   * A raid's variants (CM, Hard Mode, Expert) count as the raid: list their
   * drops under it and their WOM keys in its womKeys. Default "boss".
   */
  kind?: "raid" | "boss";
  /** OSRS Wiki file name for its icon, when it isn't "<name> icon.png" (see icons.ts). */
  icon?: string;
  /**
   * WOM boss keys (e.g. "zulrah", "chambers_of_xeric") this entry covers,
   * variants included. Reference data for future automatic matching
   * (EVENTS.md) — the bounty picks whole entries, not WOM keys.
   */
  womKeys?: string[];
  /** Max 25 (one Discord dropdown). */
  items: Item[];
}

export interface Competition {
  /** Stable id: in button ids and the R2 state path. Lowercase, digits, dashes; max 32. */
  id: string;
  title: string;
  /** Submissions are accepted while start <= now < end (ISO with offset). */
  start: string;
  end: string;
  channels: {
    /**
     * Where the board lives: one bot message with the current bounty, team
     * scores and the "Submit a drop" button, posted once at launch and edited
     * in place on every change.
     */
    board: string;
    /** Where submissions are posted for review (approvers need to see it). */
    submissions: string;
  };
  teams: Team[];
  /** Who may approve/deny (besides Administrators), e.g. mods + a captain role. */
  approverRoles: RoleRef[];
  /** Who may use /competition to adjust points (besides Administrators), e.g. mods. */
  adminRoles: RoleRef[];
  /**
   * A public page on the site at /events/<slug>, listed under "Events" in the
   * sidebar: live team points, the current bounty and the drop list. Omit for
   * no page (e.g. test runs). URL only — safe to change at any time.
   */
  page?: {
    /** Lowercase, digits, dashes. */
    slug: string;
    /** Sidebar label; defaults to `title`. */
    navTitle?: string;
  };
  /** Up to 25 raids and 100 bosses (the picker's dropdowns; see bossMenus). */
  bosses: Boss[];
  /**
   * Turns on the rotating bounty: the window is cut into `everyMinutes` slots
   * from `start`, each naming one raid entry + N boss entries of this drop list
   * on a seeded schedule (competition/bounty.ts). Drops from those entries,
   * submitted during the slot, score × multiplier. Freeze this block and the
   * list's entries (keys/kind) once launched — changing them reshuffles the
   * whole schedule, past slots included.
   */
  bounty?: {
    /** Minutes per rotation. The board refreshes at each boundary. */
    everyMinutes: number;
    /** Default 1.5. Rounded per drop. */
    multiplier?: number;
    /** Bosses per bounty (plus one raid, if the list has any). Default 3. */
    bosses?: number;
    /**
     * Later changes to `bosses`, e.g. 6 per bounty for the final 48 hours:
     * `[{ from: "2027-01-01T23:00:00-05:00", bosses: 6 }]`. Each `from` must be
     * a slot boundary (start + k × everyMinutes), in order. Slots are drawn in
     * order from one stream, so a phase leaves every earlier slot untouched.
     * Adding one mid-event is safe **only if it's deployed before its `from`**.
     * If it's deployed after, the slots it now covers are reshuffled and re-scored.
     */
    phases?: { from: string; bosses: number }[];
    /**
     * Mixed (with the competition id) into the HMAC-keyed seed. Change it to
     * get a different schedule; optional.
     */
    seed?: string;
  };
  /**
   * Turns on the "Group bonus" checkbox in the submit form: a drop got with at
   * least one other clan member scores + this fraction of its base points
   * (0.25 = +25%). Additive with the bounty: base × (1 + bounty extra + this),
   * e.g. a 🎯 group drop at ×1.5 scores ×1.75. Self-claimed; reviewers check it
   * (deny if the claim is wrong). Changing it re-scores retroactively.
   */
  groupBonus?: number;
  /**
   * Posts the secret code with @here in the board channel once the competition
   * starts. Posted once, and only if the board is launched. The code is the
   * worker secret COMPETITION_CODE_<ID> (competition/code.ts), so it never
   * appears in the public repo.
   */
  secretCode?: boolean;
}

export type SubmissionStatus = "pending" | "approved" | "denied";

/** One submission, as stored in R2. Points are NOT stored — they're derived from config. */
export interface Submission {
  /** The submit interaction's id. */
  id: string;
  userId: string;
  userName: string;
  team: string;
  boss: string;
  item: string;
  note?: string;
  /** Claimed the group bonus (got it with at least one other clan member). */
  group?: boolean;
  /** Epoch ms. */
  at: number;
  channelId: string;
  messageId: string;
  status: SubmissionStatus;
  /** Who made the latest decision (approve/deny/undo). */
  by?: string;
  decidedAt?: number;
  reason?: string;
}

/** A manual points change to a team (/competition adjust). */
export interface Adjustment {
  /** Short sequential number (1, 2, 3…) so it can be typed into /competition remove. */
  id: number;
  team: string;
  /** Positive or negative. */
  points: number;
  reason: string;
  by: string;
  /** Epoch ms. */
  at: number;
  /** Set when removed; removed adjustments are kept for the record but don't count. */
  removedBy?: string;
  removedAt?: number;
}

export interface CompetitionState {
  v: 1;
  /** The board message (set at launch), edited on every change. */
  board?: { channelId: string; messageId: string };
  /** The post-event recap message (recap.ts), edited if the recap is posted again. */
  recap?: { channelId: string; messageId: string };
  /**
   * The channel ids (sorted, comma-joined) last locked by lockChannels, so the
   * events tick only re-locks after a deploy changes them (plus hourly).
   */
  lockedChannels?: string;
  /** Start (epoch ms) of the latest bounty slot announced in the submissions channel (dedupes rotation posts). */
  announcedFrom?: number;
  /** When the secret code was posted (epoch ms). Set once; the code itself is never stored here (public). */
  codeAnnouncedAt?: number;
  submissions: Record<string, Submission>;
  /** Keyed by String(id). */
  adjustments: Record<string, Adjustment>;
}
