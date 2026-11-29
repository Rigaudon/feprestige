// Clan applications via Discord interactions (see README section in AGENTS.md).
//
// Everything that's *people* is configured in Discord, not here: who can see
// (and gets pinged for) a new application is whatever roles the "applications"
// category grants View Channel to — new channels copy its permissions. Staff
// change that in Discord's category settings; no deploy needed.
//
// Ids below are public, non-secret identifiers (like DROPS_CHANNEL_ID).

export const GUILD_ID = "1257031300741857281";

/** Category new application channels are created under (matched by id, so it can be renamed). */
export const APPLICATIONS_CATEGORY_ID = "1485801638127079565";

/**
 * Roles pinged on (and given access to) rank requests: Moderator, Co-Owner,
 * Staff. Applications instead ping whoever the category grants View Channel.
 */
export const RANK_REQUEST_ROLE_IDS = [
  "1257031300880007244", // Moderator
  "1257031300880007245", // Co-Owner
  "1476647360284332145", // Staff
];

/**
 * Role every ranked member also holds, on top of their rank role. Matched by
 * name (case-insensitive) like the rank roles, and created with no permissions
 * if missing — so staff can recolour/reorder it, but renaming it breaks the match.
 */
export const CLAN_MEMBER_ROLE_NAME = "Clan Member";

/** Where the "Apply" panel is posted (✅〢apply✅). */
export const APPLY_CHANNEL_ID = "1485800691409617006";

/** Where the rank-only panel (just "Request rank") is posted (📈〢ranking-system). */
export const RANKING_CHANNEL_ID = "1537496124041072711";

/**
 * Closed applications move to the highest-numbered category whose name matches
 * this (the existing "application archive 1..3" and the misspelt
 * "applicaction archive 4"). A full one (Discord caps categories at 50
 * channels) gets a new "application archive N+1" with the same permissions.
 */
export const ARCHIVE_CATEGORY_PATTERN = /^applica\w* archive (\d+)$/i;
export const ARCHIVE_CATEGORY_LIMIT = 50;

/**
 * Discord application public key (from the developer portal) — used to verify
 * that interaction requests really come from Discord. Public by design; the env
 * var only exists to point a different bot at this code.
 */
export const DISCORD_PUBLIC_KEY =
  process.env.DISCORD_PUBLIC_KEY ||
  "1c7f56887fc80766fd576a96a942776c7b3152a59a6d29d7c9777abe89b910ef";

/** How long the calculator link in an application channel stays valid. */
export const LINK_TTL_DAYS = 30;

export const SITE_URL = "https://feprestige.com";

export interface Question {
  /** Stable id (used as the modal input custom_id). */
  id: string;
  /** Short heading shown above the box (Discord caps it at 45 chars). */
  label: string;
  /** The full question, shown under the heading (max 100 chars). */
  description?: string;
  style: "short" | "paragraph";
  required: boolean;
  maxLength: number;
}

// A Discord modal holds at most 5 inputs; a text input allows up to 4000
// chars. Answers with maxLength <= 1024 are posted as embed fields, longer ones
// as their own embed (see answerEmbeds), split across messages if needed.
export const QUESTIONS: Question[] = [
  {
    id: "rsn",
    label: "Current OSRS display name",
    style: "short",
    required: true,
    maxLength: 12,
  },
  {
    id: "why",
    label: "Why Prestige?",
    description:
      "Why do you want to join Prestige and what are you looking for out of this clan?",
    style: "paragraph",
    required: true,
    maxLength: 4000,
  },
  {
    id: "clans",
    label: "Previous clans",
    description: "What other clans have you been in, and why did you leave?",
    style: "paragraph",
    required: true,
    maxLength: 4000,
  },
  {
    id: "know",
    label: "Know anyone in Prestige?",
    description: "Do you know anyone from Prestige? If yes, who?",
    style: "short",
    required: true,
    maxLength: 1000,
  },
  {
    id: "found",
    label: "How did you find us?",
    description: "How did you find out about the clan?",
    style: "short",
    required: true,
    maxLength: 1000,
  },
];

/** The question as it appears in the channel (description if any, else label). */
export const questionText = (q: Question) => q.description ?? q.label;
