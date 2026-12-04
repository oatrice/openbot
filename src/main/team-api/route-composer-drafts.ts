import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import {
  COMPOSER_DRAFTS_CAPABILITY,
  COMPOSER_DRAFTS_CODECS,
  COMPOSER_DRAFTS_LIMITS,
  COMPOSER_DRAFTS_ROUTES,
  type ComposerDraftRecord,
  composerDraftTextBytes,
  isComposerDraftRecord,
  isComposerDraftTarget,
} from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";
import type { TeamApiComposerDrafts } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson } from "./request-helpers";

async function run<A>(operation: Effect.Effect<A, { readonly reason: string }>): Promise<A> {
  const result = await Effect.runPromise(Effect.result(operation));
  if (Result.isSuccess(result)) return result.success;
  if (result.failure.reason === "capacity") throw new HttpError(413, sourceText("error.team.requestTooLarge"));
  throw new HttpError(500, sourceText("error.team.requestFailed"));
}

function draftOf(body: unknown, route: string): ComposerDraftRecord {
  const codec = COMPOSER_DRAFTS_CODECS.get(route);
  const decoded = codec?.request(body);
  const candidate = isDynamicRecord(decoded) ? decoded.draft : undefined;
  if (
    isDynamicRecord(candidate) &&
    isString(candidate.text) &&
    composerDraftTextBytes(candidate.text) > COMPOSER_DRAFTS_LIMITS.textBytes
  )
    throw new HttpError(413, sourceText("error.team.requestTooLarge"));
  if (!isComposerDraftRecord(candidate)) throw new HttpError(400, sourceText("error.team.requestFailed"));
  return candidate;
}

function draftsOf(body: unknown, route: string): ComposerDraftRecord[] {
  const codec = COMPOSER_DRAFTS_CODECS.get(route);
  const decoded = codec?.request(body);
  const raw = isDynamicRecord(decoded) ? decoded.drafts : undefined;
  if (!Array.isArray(raw)) throw new HttpError(400, sourceText("error.team.requestFailed"));
  const drafts: ComposerDraftRecord[] = [];
  for (const item of raw) {
    if (
      isDynamicRecord(item) &&
      isString(item.text) &&
      composerDraftTextBytes(item.text) > COMPOSER_DRAFTS_LIMITS.textBytes
    )
      throw new HttpError(413, sourceText("error.team.requestTooLarge"));
    if (!isComposerDraftRecord(item)) throw new HttpError(400, sourceText("error.team.requestFailed"));
    drafts.push(item);
  }
  return drafts;
}

function totalBytes(drafts: readonly ComposerDraftRecord[]): number {
  return drafts.reduce((total, draft) => total + composerDraftTextBytes(draft.text), 0);
}

export async function routeComposerDrafts(
  context: TeamApiRequestContext,
  drafts: TeamApiComposerDrafts | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json, empty, member } = context;
  if (method !== "POST") return "unmatched";
  const route = Object.values(COMPOSER_DRAFTS_ROUTES).find((path) => path === url.pathname);
  if (!route) return "unmatched";
  if (process.env.OPENBOT_COMPOSER_DRAFT_SYNC === "0")
    throw new HttpError(400, sourceText("error.team.composerDraftsUnsupported"));
  if (!drafts || !capabilities.has(COMPOSER_DRAFTS_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.composerDraftsUnsupported"));
  const body = await readJson(request);
  if (route === COMPOSER_DRAFTS_ROUTES.read) return json(200, { drafts: drafts.records(member.id) });
  if (route === COMPOSER_DRAFTS_ROUTES.set)
    return json(200, { draft: await run(drafts.upsert(member.id, draftOf(body, route))) });
  if (route === COMPOSER_DRAFTS_ROUTES.batch) {
    const incoming = draftsOf(body, route);
    if (totalBytes(incoming) > COMPOSER_DRAFTS_LIMITS.batchBytes)
      throw new HttpError(413, sourceText("error.team.requestTooLarge"));
    const saved: ComposerDraftRecord[] = [];
    for (const draft of incoming) saved.push(await run(drafts.upsert(member.id, draft)));
    return json(200, { drafts: saved });
  }
  if (route === COMPOSER_DRAFTS_ROUTES.deleteAll) return json(200, { deleted: await run(drafts.removeAll(member.id)) });
  const codec = COMPOSER_DRAFTS_CODECS.get(route);
  const decoded = codec?.request(body);
  const id = isDynamicRecord(decoded) ? decoded.id : undefined;
  const target = isDynamicRecord(decoded) ? decoded.target : undefined;
  const selector = isString(id) ? { id } : isComposerDraftTarget(target) ? { target } : null;
  if (!selector) throw new HttpError(400, sourceText("error.team.requestFailed"));
  if (await run(drafts.remove(member.id, selector))) return json(200, { deleted: true });
  return empty(204);
}
