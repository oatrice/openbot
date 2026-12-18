// @vitest-environment node

import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import {
  COMPOSER_DRAFTS_CAPABILITY,
  COMPOSER_DRAFTS_ROUTES,
  type ComposerDraftRecord,
} from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import type { TeamApiComposerDrafts } from "./dependencies";
import type { HttpError } from "./http-error";
import type { TeamApiRequestContext } from "./request-context";
import { routeComposerDrafts } from "./route-composer-drafts";
import { type TeamSyncSources, type TeamSyncViewer, teamSyncCollections } from "./sync-collections";

const draft: ComposerDraftRecord = {
  id: "draft-1",
  kind: "agent",
  serverId: "srv-1",
  targetId: "agent-1",
  threadId: null,
  text: "hello",
  attachments: [],
  replyToMessageId: null,
  updatedAt: 1_700_000_000_000,
  writerId: "writer-1",
  deleted: false,
};

function request(path: string, body: unknown): IncomingMessage {
  const bytes = Buffer.from(JSON.stringify(body));
  const req = new IncomingMessage(new Socket());
  req.method = "POST";
  req.url = path;
  req.headers = {
    host: "localhost",
    "content-type": "application/json",
    "content-length": String(bytes.length),
  };
  req.push(bytes);
  req.push(null);
  return req;
}

function context(options: { path?: string; body?: unknown; capability?: boolean; method?: string }): {
  ctx: TeamApiRequestContext;
  responses: Array<{ status: number; value: unknown }>;
} {
  const responses: Array<{ status: number; value: unknown }> = [];
  const path = options.path ?? COMPOSER_DRAFTS_ROUTES.read;
  const req = request(path, options.body ?? {});
  const method = options.method ?? "POST";
  req.method = method;
  const ctx: TeamApiRequestContext = {
    request: req,
    response: new ServerResponse(req),
    method,
    url: new URL(path, "http://localhost"),
    protocol: 10,
    capabilities: new Set(options.capability === false ? [] : [COMPOSER_DRAFTS_CAPABILITY]),
    member: {
      id: "member-1",
      username: "member-1",
      email: null,
      name: null,
      role: "owner",
      createdAt: "2026-01-01T00:00:00.000Z",
      disabled: false,
    },
    token: "token",
    sessionId: "session",
    sessionExpiresAt: "2027-01-01T00:00:00.000Z",
    fromChrome: false,
    sentMessage: () => undefined,
    agentLevel: () => "manage",
    json: (status, value) => {
      responses.push({ status, value });
      return "handled";
    },
    empty: (status) => {
      responses.push({ status, value: null });
      return "handled";
    },
  };
  return { responses, ctx };
}

function draftsStore(records: readonly ComposerDraftRecord[]): TeamApiComposerDrafts {
  return {
    records: () => records,
    upsert: (_memberId, incoming) => Effect.succeed(incoming),
    remove: () => Effect.succeed(true),
    removeAll: () => Effect.succeed(records.length),
    subscribe: () => () => undefined,
  };
}

afterEach(() => {
  delete process.env.OPENBOT_COMPOSER_DRAFT_SYNC;
});

describe("routeComposerDrafts", () => {
  it("returns drafts for a capable member", async () => {
    const { ctx, responses } = context({});
    await expect(routeComposerDrafts(ctx, draftsStore([draft]))).resolves.toBe("handled");
    expect(responses).toEqual([{ status: 200, value: { drafts: [draft] } }]);
  });

  it("denies the route without the capability", async () => {
    const { ctx } = context({ capability: false });
    await expect(routeComposerDrafts(ctx, draftsStore([draft]))).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<HttpError>);
  });

  it("denies the route when the host has no draft store", async () => {
    const { ctx } = context({});
    await expect(routeComposerDrafts(ctx, undefined)).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<HttpError>);
  });

  it("hides the route when draft sync is disabled by env", async () => {
    process.env.OPENBOT_COMPOSER_DRAFT_SYNC = "0";
    const { ctx } = context({});
    await expect(routeComposerDrafts(ctx, draftsStore([draft]))).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<HttpError>);
  });

  it("ignores non-POST and unknown routes", async () => {
    const { ctx } = context({ method: "GET" });
    await expect(routeComposerDrafts(ctx, draftsStore([draft]))).resolves.toBe("unmatched");
    const unknown = context({ path: "/v1/other" });
    await expect(routeComposerDrafts(unknown.ctx, draftsStore([draft]))).resolves.toBe("unmatched");
  });
});

function viewer(capabilities: readonly string[]): TeamSyncViewer {
  return {
    member: { id: "member-1", role: "owner" },
    protocol: 10,
    hiddenAgentIds: new Set<string>(),
    capabilities: new Set(capabilities),
  };
}

function unused(name: string): never {
  throw new Error(`Unexpected ${name} call`);
}

const sources: TeamSyncSources = {
  agents: () => ({
    listAgents: () => [],
    listQueue: () => unused("listQueue"),
    listConversationReads: () => unused("listConversationReads"),
    listRoutines: () => unused("listRoutines"),
  }),
  agentsReady: () => null,
  channels: () => undefined,
  hiddenAgents: () => undefined,
  sidebarPins: () => undefined,
  notificationLevels: () => undefined,
  sidebarLayout: () => ({ getSnapshot: () => unused("sidebarLayout") }),
  workflows: () => undefined,
  crm: () => undefined,
  composerDrafts: () => ({
    records: (memberId: string) => (memberId === "member-1" ? [draft] : []),
  }),
  response: () => unused("response"),
};

describe("composer-drafts sync collection", () => {
  const collection = teamSyncCollections(sources).find((item) => item.name === "composer-drafts.v1");

  it("serializes drafts keyed by id for a capable viewer", async () => {
    expect(collection).toBeDefined();
    const rows = await collection?.read(viewer([COMPOSER_DRAFTS_CAPABILITY]), null);
    expect(rows).toEqual([[draft.id, draft]]);
  });

  it("returns null without the capability", async () => {
    const rows = await collection?.read(viewer([]), null);
    expect(rows).toBeNull();
  });

  it("returns null when draft sync is disabled by env", async () => {
    process.env.OPENBOT_COMPOSER_DRAFT_SYNC = "0";
    const rows = await collection?.read(viewer([COMPOSER_DRAFTS_CAPABILITY]), null);
    expect(rows).toBeNull();
  });

  it("returns only requested keys from readKeys", () => {
    const capable = viewer([COMPOSER_DRAFTS_CAPABILITY]);
    expect(collection?.readKeys?.(capable, null, [draft.id])).toEqual([[draft.id, draft]]);
    expect(collection?.readKeys?.(capable, null, ["missing"])).toEqual([]);
  });
});
