import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

const VERSION = "0.96.3";
const tempRoots: string[] = [];

type RecordedRequest = {
  method: string;
  path: string;
  body: Buffer;
};

function makeAssets(tag: string): { root: string; releaseDir: string; androidDir: string; dmg: string; zip: string } {
  const root = mkdtempSync(join(tmpdir(), "openbot-gitlab-release-"));
  tempRoots.push(root);
  const releaseDir = join(root, "release-assets");
  const androidDir = join(root, "android-assets");
  mkdirSync(releaseDir);
  mkdirSync(androidDir);
  const dmg = `OpenBot-${tag.slice(1)}-arm64.dmg`;
  const zip = `OpenBot-${tag.slice(1)}-arm64.zip`;
  writeFileSync(join(releaseDir, dmg), "dmg");
  writeFileSync(join(releaseDir, zip), "zip");
  writeFileSync(join(releaseDir, "build-info.txt"), "SIGNED=0\n");
  return { root, releaseDir, androidDir, dmg, zip };
}

function failureDetails(error: unknown): { status: number; output: string } {
  if (typeof error !== "object" || error === null) {
    return { status: 1, output: String(error) };
  }
  const status = "code" in error && typeof error.code === "number" ? error.code : 1;
  const stdout = "stdout" in error && typeof error.stdout === "string" ? error.stdout : "";
  const stderr = "stderr" in error && typeof error.stderr === "string" ? error.stderr : "";
  return { status, output: `${stdout}\n${stderr}` };
}

async function runReleaseScript(
  pipelineTag: string,
  assets: ReturnType<typeof makeAssets>,
): Promise<{ apiUrl: string; requests: RecordedRequest[]; status: number; output: string }> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const path = req.url ?? "";
      const method = req.method ?? "";
      requests.push({ method, path, body: Buffer.concat(chunks) });
      if (method === "GET" && path.startsWith(`/api/v4/projects/1/repository/tags?`)) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("[]");
        return;
      }
      if (method === "GET" && path.startsWith("/api/v4/projects/1/repository/tags/")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ name: pipelineTag }));
        return;
      }
      if (method === "GET" && path.includes("/releases/")) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "404 Not Found" }));
        return;
      }
      if (method === "PUT" && path.includes("/packages/generic/")) {
        res.writeHead(201, { "content-type": "application/json" });
        res.end("{}");
        return;
      }
      if (method === "POST" && path === "/api/v4/projects/1/releases") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ tag_name: pipelineTag }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "unexpected request" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server did not bind a port");

  try {
    const apiUrl = `http://127.0.0.1:${address.port}/api/v4`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CI_API_V4_URL: apiUrl,
      CI_PROJECT_ID: "1",
      CI_PROJECT_PATH: "oatricedev/openbot",
      CI_SERVER_URL: "http://gitlab.example",
      CI_COMMIT_SHA: "0123456789abcdef",
      CI_COMMIT_TAG: pipelineTag,
      GITLAB_TOKEN: "test-token",
      RELEASE_ASSETS_DIR: assets.releaseDir,
      ANDROID_ASSETS_DIR: assets.androidDir,
      REQUIRE_ANDROID_ASSETS: "0",
      DRY_RUN: "0",
    };
    try {
      const result = await execFileAsync("bun", ["scripts/gitlab-macos-release.ts"], {
        cwd: process.cwd(),
        env,
        timeout: 15000,
      });
      return { apiUrl, requests, status: 0, output: `${result.stdout}\n${result.stderr}` };
    } catch (error) {
      return { apiUrl, requests, ...failureDetails(error) };
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("gitlab-macos-release release version", () => {
  it("accepts fork oat tag and publishes release with the full fork version", async () => {
    const assets = makeAssets("v0.96.3-oat.9");
    const { apiUrl, requests, status, output } = await runReleaseScript("v0.96.3-oat.9", assets);

    expect(status, output).toBe(0);
    const uploads = requests.filter((request) => request.method === "PUT").map((request) => request.path);
    expect(uploads).toEqual([
      `/api/v4/projects/1/packages/generic/openbot-macos/${VERSION}-oat.9/${assets.dmg}`,
      `/api/v4/projects/1/packages/generic/openbot-macos/${VERSION}-oat.9/${assets.zip}`,
    ]);
    const releaseRequest = requests.find(
      (request) => request.method === "POST" && request.path === "/api/v4/projects/1/releases",
    );
    expect(releaseRequest).toBeDefined();
    const payload = JSON.parse(releaseRequest?.body.toString("utf8") ?? "{}");
    expect(payload.tag_name).toBe(`v${VERSION}-oat.9`);
    expect(payload.name).toBe(`OpenBot ${VERSION}-oat.9`);
    expect(payload.description).toContain(`OpenBot ${VERSION}-oat.9 (macOS)`);
    expect(payload.assets.links).toEqual([
      {
        name: assets.dmg,
        url: `${apiUrl}/projects/1/packages/generic/openbot-macos/${VERSION}-oat.9/${assets.dmg}`,
        link_type: "package",
      },
      {
        name: assets.zip,
        url: `${apiUrl}/projects/1/packages/generic/openbot-macos/${VERSION}-oat.9/${assets.zip}`,
        link_type: "package",
      },
    ]);
  });

  it("keeps plain release tag behavior with the base package version", async () => {
    const assets = makeAssets(`v${VERSION}`);
    const { requests, status, output } = await runReleaseScript(`v${VERSION}`, assets);

    expect(status, output).toBe(0);
    const releaseRequest = requests.find(
      (request) => request.method === "POST" && request.path === "/api/v4/projects/1/releases",
    );
    const payload = JSON.parse(releaseRequest?.body.toString("utf8") ?? "{}");
    expect(payload.tag_name).toBe(`v${VERSION}`);
    expect(payload.name).toBe(`OpenBot ${VERSION}`);
    expect(payload.description).toContain(`OpenBot ${VERSION} (macOS)`);
    const uploads = requests.filter((request) => request.method === "PUT").map((request) => request.path);
    expect(uploads.every((path) => path.includes(`/packages/generic/openbot-macos/${VERSION}/`))).toBe(true);
  });

  it("rejects a fork tag whose base version does not match package.json", async () => {
    const assets = makeAssets("v0.96.2-oat.1");
    const { requests, status, output } = await runReleaseScript("v0.96.2-oat.1", assets);

    expect(status).toBe(1);
    expect(output).toContain("does not match package.json version 0.96.3");
    expect(requests.some((request) => request.method === "PUT" || request.method === "POST")).toBe(false);
  });

  it("rejects malformed or non-oat tag suffixes", async () => {
    for (const malformed of ["v0.96.3-beta.1", "v0.96.3-oat.0", "v0.96.3-oat.01", "0.96.3-oat.1"]) {
      const assets = makeAssets("v0.96.3-oat.9");
      const { requests, status, output } = await runReleaseScript(malformed, assets);
      expect(status, malformed).toBe(1);
      expect(output, malformed).toContain("is not allowed");
      expect(
        requests.some((request) => request.method === "PUT" || request.method === "POST"),
        malformed,
      ).toBe(false);
    }
  });
});
