// Competition state in R2 (the existing feprestige-drops bucket, so nothing new
// to bind or hand off): competitions/<id>/state.json. Public via r2.dev like the
// drops/wiki manifests — it holds only Discord names/ids and item keys, and a
// future site page can read it.
//
// Two reviewers can click at the same moment, so writes are optimistic: read
// with its etag, apply the change, put only if the etag still matches, and
// retry on a mismatch. That makes approve/deny idempotent and race-free.

import { getCloudflareContext } from "@opennextjs/cloudflare";

import { DROPS_BUCKET_BINDING } from "../../env";
import type { CompetitionState } from "./types";

interface R2ObjectLike {
  etag: string;
  json<T>(): Promise<T>;
}
interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: string,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      onlyIf?: { etagMatches?: string };
    },
  ): Promise<unknown | null>;
}

async function getBucket(): Promise<R2BucketLike> {
  const ctx = await getCloudflareContext({ async: true });
  const bucket = (ctx.env as unknown as Record<string, R2BucketLike | undefined>)[
    DROPS_BUCKET_BINDING
  ];
  if (!bucket) throw new Error(`R2 binding "${DROPS_BUCKET_BINDING}" is not configured`);
  return bucket;
}

const keyFor = (competitionId: string) => `competitions/${competitionId}/state.json`;
const empty = (): CompetitionState => ({ v: 1, submissions: {}, adjustments: {} });

async function read(bucket: R2BucketLike, id: string) {
  const obj = await bucket.get(keyFor(id));
  if (!obj) return { state: empty(), etag: null };
  return { state: { ...empty(), ...(await obj.json<Partial<CompetitionState>>()) }, etag: obj.etag };
}

export async function readState(competitionId: string): Promise<CompetitionState> {
  return (await read(await getBucket(), competitionId)).state;
}

/**
 * Applies `change` to the latest state and saves it if `change` says so,
 * retrying from a fresh read if someone else wrote in between. `change` may
 * mutate the state; return `save: false` to write nothing (e.g. already decided).
 */
export async function updateState<R>(
  competitionId: string,
  change: (s: CompetitionState) => { save: boolean; result: R },
): Promise<R> {
  const bucket = await getBucket();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await read(bucket, competitionId);
    const { save, result } = change(state);
    if (!save) return result;
    const saved = await bucket.put(keyFor(competitionId), JSON.stringify(state), {
      httpMetadata: { contentType: "application/json", cacheControl: "no-cache" },
      // First write has nothing to match; a create race is near-impossible here.
      ...(etag ? { onlyIf: { etagMatches: etag } } : {}),
    });
    if (saved !== null) return result;
  }
  throw new Error(`competition ${competitionId}: state kept changing, gave up`);
}
