// @vitest-environment node
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import type { AttachmentOperationError } from "./attachment-effects";
import { resolveWorkspaceFile, WorkspacePathRefused } from "./workspace-paths";

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function temporaryRoot(label: string): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), `openbot-${label}-`)));
  roots.push(root);
  return root;
}

async function fileAt(root: string, path: string): Promise<string> {
  const full = join(root, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, "content");
  return realpath(full);
}

const agent = (workspacePath: string) => ({ id: "agent-1", workspacePath });

interface History {
  fileHistory?: string[];
  workFolders?: string[];
}

function resolve(workspace: string, path: string, history: History) {
  return Effect.runPromiseExit(resolveWorkspaceFile(agent(workspace), path, { allowOutside: true, ...history }));
}

function refusal(exit: Exit.Exit<unknown, AttachmentOperationError>): WorkspacePathRefused | null {
  if (!Exit.isFailure(exit)) return null;
  const failure = Cause.findErrorOption(exit.cause);
  if (failure._tag === "None") return null;
  const cause = failure.value.cause;
  return cause instanceof WorkspacePathRefused ? cause : null;
}

describe("resolveWorkspaceFile relative/encoded paths", () => {
  it("resolves a relative outside-workspace path with spaces", async () => {
    const workspace = await temporaryRoot("workspace");
    const outside = await temporaryRoot("outside");
    const dir = join(outside, "sub dir");
    await mkdir(dir, { recursive: true });
    const full = join(dir, "notes file.md");
    await writeFile(full, "content");
    const target = await realpath(full);
    const relativePath = join("..", basename(outside), "sub dir", "notes file.md");
    const exit = await resolve(workspace, relativePath, { workFolders: [outside] });
    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(target);
  });

  it("resolves an encoded workspace path once (no double-decode)", async () => {
    const workspace = await temporaryRoot("workspace");
    await mkdir(join(workspace, "my folder"), { recursive: true });
    const full = join(workspace, "my folder", "file.md");
    await writeFile(full, "content");
    const target = await realpath(full);
    const exit = await resolve(workspace, "my%20folder/file.md", {});
    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(target);
  });
});

describe("resolveWorkspaceFile with a short file name", () => {
  it("refuses a short name that matches two files in the file history instead of opening one", async () => {
    const workspace = await temporaryRoot("workspace");
    const doomscroll = await fileAt(workspace, "clips/02-doomscroll/plan.md");
    const sleepMemory = await fileAt(workspace, "clips/05-sleep-memory/plan.md");

    // The newest entry comes last: the old code reversed the list and took the first match.
    const exit = await resolve(workspace, "plan.md", { fileHistory: [sleepMemory, doomscroll] });

    const refused = refusal(exit);
    expect(refused?.reason).toBe("ambiguous");
    if (refused) {
      expect(refused.message).toContain("plan.md");
      expect(refused.message).toContain("02-doomscroll");
      expect(refused.message).toContain("05-sleep-memory");
      // A joined server member must not get the host's file paths.
      expect(refused.memberMessage).not.toContain("02-doomscroll");
      expect(refused.memberMessage).not.toContain("05-sleep-memory");
    }
  });

  it("refuses a short name that matches two work folders", async () => {
    const workspace = await temporaryRoot("workspace");
    const first = await temporaryRoot("first");
    const second = await temporaryRoot("second");
    await fileAt(first, "plan.md");
    await fileAt(second, "plan.md");

    const exit = await resolve(workspace, "plan.md", { workFolders: [first, second] });

    expect(refusal(exit)?.reason).toBe("ambiguous");
  });

  it("opens the only file that matches a short name in the file history", async () => {
    const workspace = await temporaryRoot("workspace");
    const only = await fileAt(workspace, "clips/05-sleep-memory/plan.md");

    const exit = await resolve(workspace, "plan.md", { fileHistory: [only] });

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(only);
  });

  it("opens a file when the same path is in the file history more than once", async () => {
    const workspace = await temporaryRoot("workspace");
    const only = await fileAt(workspace, "clips/05-sleep-memory/plan.md");

    const exit = await resolve(workspace, "plan.md", {
      fileHistory: [only, "clips/05-sleep-memory/plan.md", `${only}:12`],
    });

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(only);
  });

  it("opens the exact file when the link has the longer relative path", async () => {
    const workspace = await temporaryRoot("workspace");
    const doomscroll = await fileAt(workspace, "clips/02-doomscroll/plan.md");
    const sleepMemory = await fileAt(workspace, "clips/05-sleep-memory/plan.md");

    const exit = await resolve(workspace, "clips/05-sleep-memory/plan.md", {
      fileHistory: [sleepMemory, doomscroll],
    });

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(sleepMemory);
  });

  it("skips a file history entry that no longer exists", async () => {
    const workspace = await temporaryRoot("workspace");
    const gone = join(workspace, "clips/02-doomscroll/plan.md");
    const only = await fileAt(workspace, "clips/05-sleep-memory/plan.md");

    const exit = await resolve(workspace, "plan.md", { fileHistory: [gone, only] });

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(only);
  });
});

describe("resolveWorkspaceFile path decoding and work folder lookup", () => {
  it("resolves an absolute path with spaces inside the workspace", async () => {
    const workspace = await temporaryRoot("workspace");
    const target = await fileAt(workspace, "Software Project/index.html");

    const exit = await Effect.runPromiseExit(resolveWorkspaceFile(agent(workspace), target, { allowOutside: true }));

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(target);
  });

  it("decodes a percent-encoded absolute path once", async () => {
    const workspace = await temporaryRoot("workspace");
    const target = await fileAt(workspace, "Software Project/index.html");
    const encoded = target.replace("Software Project", "Software%20Project");

    const exit = await Effect.runPromiseExit(resolveWorkspaceFile(agent(workspace), encoded, { allowOutside: true }));

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(target);
  });

  it("does not double-decode percent-encoded paths (%2520)", async () => {
    const workspace = await temporaryRoot("workspace");
    const literal = await fileAt(workspace, "Software%20Project/index.html");

    const exit = await Effect.runPromiseExit(
      resolveWorkspaceFile(agent(workspace), literal.replace("Software%20Project", "Software%2520Project"), {
        allowOutside: true,
      }),
    );

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(literal);
  });

  it("resolves a relative path to an existing file under the agent working folder", async () => {
    const workspace = await temporaryRoot("workspace");
    const target = await fileAt(workspace, "03-vertical/dashboard/index.html");

    const exit = await Effect.runPromiseExit(
      resolveWorkspaceFile(agent(workspace), "03-vertical/dashboard/index.html", { allowOutside: true }),
    );

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) expect(exit.value.path).toBe(target);
  });

  it("resolves a relative path outside the workspace when a work folder contains it", async () => {
    const workspace = await temporaryRoot("workspace");
    const outside = await temporaryRoot("outside");
    const target = await fileAt(outside, "03-vertical/dashboard/index.html");

    const exit = await resolve(workspace, "03-vertical/dashboard/index.html", {
      workFolders: [outside],
    });

    expect(Exit.isSuccess(exit)).toBe(true);
    if (Exit.isSuccess(exit)) {
      expect(exit.value.path).toBe(target);
      expect(exit.value.insideWorkspace).toBe(false);
    }
  });
});

describe("resolveWorkspaceFile traversal guards", () => {
  it("refuses a relative traversal path outside workspace when outside access is disabled", async () => {
    const workspace = await temporaryRoot("workspace");
    const outside = await temporaryRoot("outside");
    await fileAt(outside, "secret.md");

    const exit = await Effect.runPromiseExit(
      resolveWorkspaceFile(agent(workspace), `../${basename(outside)}/secret.md`, {}),
    );

    expect(refusal(exit)?.reason).toBe("outside");
  });

  it("refuses an encoded traversal path outside workspace when outside access is disabled", async () => {
    const workspace = await temporaryRoot("workspace");
    const outside = await temporaryRoot("outside");
    await fileAt(outside, "secret.md");

    const exit = await Effect.runPromiseExit(
      resolveWorkspaceFile(agent(workspace), `..%2F${basename(outside)}%2Fsecret.md`, {}),
    );

    expect(refusal(exit)?.reason).toBe("outside");
  });
});
