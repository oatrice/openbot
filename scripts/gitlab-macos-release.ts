import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { z } from "zod";
import { buildReleasePayload } from "./gitlab-release-payload";
import { checkReleaseTag } from "./release-tag";

const logger = createOpenBotLogger("gitlab-macos-release");

const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1";
const apiUrl = (process.env.CI_API_V4_URL ?? "https://gitlab.com/api/v4").replace(/\/$/, "");
const projectId = process.env.CI_PROJECT_ID ?? "";
const projectPath = process.env.CI_PROJECT_PATH ?? "oatricedev/openbot";
const serverUrl = (process.env.CI_SERVER_URL ?? "https://gitlab.com").replace(/\/$/, "");
const commitSha = process.env.CI_COMMIT_SHA ?? "";
const token = process.env.GITLAB_TOKEN ?? process.env.CI_JOB_TOKEN ?? "";
const assetsDir = process.env.RELEASE_ASSETS_DIR ?? "release-assets";
const androidAssetsDir = process.env.ANDROID_ASSETS_DIR ?? "android-assets";

function fail(message: string): never {
  logger.error(`release:create: ${message}`);
  logger.error(
    "Rollback (manual): delete the release with the GitLab UI or API, then delete the tag the same way. This job never deletes anything.",
  );
  process.exit(1);
}

const packageSchema = z.object({ version: z.string() });
const packageParsed = packageSchema.safeParse(JSON.parse(readFileSync("package.json", "utf8")));
const packageVersion = packageParsed.success ? packageParsed.data.version : "";
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(packageVersion)) {
  fail(`package.json has no usable version (got "${String(packageVersion)}").`);
}
// Accept both plain release tags and the fork's -oat.N tags via the same
// validation used by build:macos/build:android, and use the full fork version
// in the release title, notes and generic package path.
const pipelineTag = process.env.CI_COMMIT_TAG ?? "";
let tag = `v${packageVersion}`;
if (pipelineTag) {
  const result = checkReleaseTag(pipelineTag, packageVersion);
  if (!result.ok) fail(result.message);
  tag = pipelineTag;
}
const version = tag.slice(1);

if (!existsSync(assetsDir)) fail(`asset directory ${assetsDir}/ is missing.`);
const files = readdirSync(assetsDir)
  .filter((name) => name.endsWith(".dmg") || name.endsWith(".zip"))
  .sort();
const dmgs = files.filter((name) => name.endsWith(".dmg"));
const zips = files.filter((name) => name.endsWith(".zip"));
if (dmgs.length !== 1 || zips.length !== 1) {
  fail(`expected exactly one .dmg and one .zip in ${assetsDir}/, found: ${files.join(", ") || "none"}.`);
}

const infoPath = join(assetsDir, "build-info.txt");
const info = new Map<string, string>();
if (existsSync(infoPath)) {
  for (const line of readFileSync(infoPath, "utf8").split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) info.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
}
const signed = info.get("SIGNED") === "1";

const androidFiles = existsSync(androidAssetsDir)
  ? readdirSync(androidAssetsDir)
      .filter((name) => name.endsWith(".apk") || name.endsWith(".aab"))
      .sort()
  : [];
if (process.env.REQUIRE_ANDROID_ASSETS === "1" && androidFiles.length === 0) {
  fail(`expected Android .apk or .aab files in ${androidAssetsDir}/, found none.`);
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function zipEntryNames(buffer: Buffer): string[] {
  const signature = 0x06054b50;
  let end = -1;
  const earliest = Math.max(0, buffer.length - 22 - 65536);
  for (let i = buffer.length - 22; i >= earliest; i--) {
    if (buffer.readUInt32LE(i) === signature) {
      end = i;
      break;
    }
  }
  if (end < 0) fail("artifact is not a readable zip file.");
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      fail("artifact zip directory is corrupt.");
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) fail("artifact zip directory is corrupt.");
    names.push(buffer.subarray(nameStart, nameEnd).toString("utf8"));
    offset = nameEnd + extraLength + commentLength;
  }
  return names;
}

const assetPaths = [
  ...files.map((name) => join(assetsDir, name)),
  ...androidFiles.map((name) => join(androidAssetsDir, name)),
];
const checksums = assetPaths.map((path) => ({ name: basename(path), path, sha256: sha256(path) }));
for (const row of checksums) logger.info(`sha256  ${row.sha256}  ${row.name}`);

const requiredAbis = ["armeabi-v7a", "arm64-v8a", "x86", "x86_64"] as const;
for (const row of checksums) {
  if (!row.name.endsWith(".aab") && !row.name.endsWith(".apk")) continue;
  const found = new Set<string>();
  for (const entry of zipEntryNames(readFileSync(row.path))) {
    for (const abi of requiredAbis) {
      if (entry.includes(`lib/${abi}/`)) found.add(abi);
    }
  }
  const missing = requiredAbis.filter((abi) => !found.has(abi));
  if (missing.length > 0) {
    fail(
      `Android artifact ${row.name} is missing ABI(s): ${missing.join(", ")}. ` +
        `Found: ${[...found].join(", ") || "none"}. A released artifact must contain all ABIs.`,
    );
  }
}

const errorSchema = z.object({
  message: z.union([z.string(), z.array(z.string())]).optional(),
  error: z.union([z.string(), z.array(z.string())]).optional(),
});

function errorText(body: unknown): string {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return "";
  const parts: string[] = [];
  for (const value of [parsed.data.message, parsed.data.error]) {
    if (typeof value === "string") parts.push(value);
    else if (Array.isArray(value)) parts.push(value.join("; "));
  }
  return parts.join("; ");
}

async function api(
  method: string,
  path: string,
  body?: BodyInit,
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; body: unknown; text: string; headers: Headers }> {
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: { "PRIVATE-TOKEN": token, ...extraHeaders },
    body,
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text.slice(0, 300);
  }
  return { status: response.status, body: parsed, text, headers: response.headers };
}

function errorDetails(result: { body: unknown; text: string; headers: Headers }): string {
  const message = errorText(result.body);
  const bodyText = message || result.text.trim().slice(0, 300) || "(empty body)";
  const hints = ["x-request-id", "cf-ray", "server", "content-type", "www-authenticate"]
    .map((name) => {
      const value = result.headers.get(name);
      return value ? `${name}=${value}` : "";
    })
    .filter(Boolean);
  return hints.length > 0 ? `${bodyText} [${hints.join("; ")}]` : bodyText;
}

if (!dryRun && (!projectId || !commitSha || !token)) {
  fail("CI_PROJECT_ID, CI_COMMIT_SHA and GITLAB_TOKEN or CI_JOB_TOKEN are required.");
}

const tagsSchema = z.array(
  z.object({
    name: z.string(),
    commit: z.object({ created_at: z.string().optional() }).optional(),
  }),
);
const mergedMrsSchema = z.array(z.object({ iid: z.number(), title: z.string().optional() }));

let tagExists = false;
let releaseExists = false;
let previousTag: { name: string; createdAt: string } | null = null;
const mergedMrs: string[] = [];

if (token && projectId) {
  const tagRes = await api("GET", `/projects/${projectId}/repository/tags/${encodeURIComponent(tag)}`);
  tagExists = tagRes.status === 200;
  const releaseRes = await api("GET", `/projects/${projectId}/releases/${encodeURIComponent(tag)}`);
  releaseExists = releaseRes.status === 200;
  if (tagRes.status !== 200 && tagRes.status !== 404) {
    fail(`tag lookup failed with HTTP ${tagRes.status}: ${errorDetails(tagRes)}`);
  }
  if (releaseRes.status !== 200 && releaseRes.status !== 404) {
    fail(`release lookup failed with HTTP ${releaseRes.status}: ${errorDetails(releaseRes)}`);
  }
  // GitLab rejects order_by=created with HTTP 400; updated is a supported value.
  const tagsRes = await api("GET", `/projects/${projectId}/repository/tags?per_page=20&order_by=updated`);
  const tagsParsed = tagsRes.status === 200 ? tagsSchema.safeParse(tagsRes.body) : null;
  if (tagsParsed?.success) {
    const prev = tagsParsed.data.find((row) => row.name !== tag && /^v\d+\.\d+\.\d+/.test(row.name));
    if (prev) {
      previousTag = { name: prev.name, createdAt: prev.commit?.created_at ?? "" };
    }
  }
  if (previousTag?.createdAt) {
    const mrRes = await api(
      "GET",
      `/projects/${projectId}/merge_requests?state=merged&target_branch=main&updated_after=${encodeURIComponent(previousTag.createdAt)}&per_page=100`,
    );
    const mrsParsed = mrRes.status === 200 ? mergedMrsSchema.safeParse(mrRes.body) : null;
    if (mrsParsed?.success) {
      for (const row of mrsParsed.data) {
        mergedMrs.push(`!${row.iid} ${row.title ?? ""}`.trim());
      }
    }
  }
}

if (releaseExists) {
  fail(`release ${tag} already exists. Nothing was changed. Delete the release and the tag to redo it.`);
}
if (tagExists) {
  logger.info(`release:create: tag ${tag} exists but no release does. Continuing and creating only the release.`);
}

const signedLine = signed ? "Signed and notarized macOS build." : "Unsigned build: right-click > Open on first launch.";
const notes = [
  `OpenBot ${version} (macOS)`,
  "",
  `Commit: ${commitSha || "(local dry run)"}`,
  signedLine,
  ...(androidFiles.length > 0 ? ["Android: signed build (EAS credentials)."] : []),
  "",
  "SHA-256:",
  ...checksums.map((row) => `- \`${row.name}\` ${row.sha256}`),
  "",
  previousTag ? `Merged merge requests since ${previousTag.name}:` : "Merged merge requests:",
  ...(mergedMrs.length > 0 ? mergedMrs.map((row) => `- ${row}`) : ["- (none found)"]),
  "",
  `Rollback: delete this release, then delete tag \`${tag}\` (GitLab UI or API).`,
].join("\n");

const plan = {
  dryRun,
  version,
  packageVersion,
  tag,
  commitSha: commitSha || null,
  signed,
  assets: checksums,
  tagExists,
  releaseExists,
  previousTag: previousTag?.name ?? null,
  mergedMrCount: mergedMrs.length,
};
logger.info(JSON.stringify(plan, null, 2));

if (dryRun) {
  logger.info("release:create: dry run done. Nothing was created or uploaded.");
  process.exit(0);
}

if (!tagExists) {
  const created = await api(
    "POST",
    `/projects/${projectId}/repository/tags`,
    new URLSearchParams({ tag_name: tag, ref: commitSha }),
  );
  if (created.status !== 201 && created.status !== 200) {
    fail(`tag creation failed with HTTP ${created.status}: ${errorDetails(created)}`);
  }
  logger.info(`release:create: created tag ${tag} at ${commitSha}.`);
}

const links: Array<{ name: string; url: string; linkType: string }> = [];
for (const row of checksums) {
  // api() prepends apiUrl, so pass a relative path. The absolute url is for the release links only.
  const packagePath = `/projects/${projectId}/packages/generic/openbot-macos/${version}/${encodeURIComponent(row.name)}`;
  const url = `${apiUrl}${packagePath}`;
  const file = Bun.file(row.path);
  logger.info(`release:create: uploading ${row.name} (${file.size} bytes).`);
  const uploaded = await api("PUT", packagePath, file, {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(file.size),
  });
  if (uploaded.status !== 201 && uploaded.status !== 200) {
    fail(`upload of ${row.name} failed with HTTP ${uploaded.status}: ${errorDetails(uploaded)}`);
  }
  logger.info(`release:create: uploaded ${row.name} to the generic package registry.`);
  links.push({ name: row.name, url, linkType: "package" });
}

const releaseBody = buildReleasePayload({ tag, version, notes, links });
const release = await api("POST", `/projects/${projectId}/releases`, releaseBody, {
  "Content-Type": "application/json",
});
if (release.status !== 201 && release.status !== 200) {
  fail(
    `release creation failed with HTTP ${release.status}: ${errorDetails(release)}. ` +
      `Tag ${tag} was kept; create the release again after you fix the cause.`,
  );
}
logger.info(`release:create: created release ${tag}: ${serverUrl}/${projectPath}/-/releases/${tag}`);
logger.info("Rollback if needed: delete the release, then delete the tag (see docs/RELEASING.md).");
