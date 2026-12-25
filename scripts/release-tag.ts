import { readFileSync } from "node:fs";

export interface ReleaseTagCheck {
  ok: boolean;
  message: string;
}

const PKG_VERSION_RE = /^\d+\.\d+\.\d+$/;
const OAT_TAG_RE = /^v(\d+\.\d+\.\d+)(?:-oat\.([1-9]\d*))?$/;

export function checkReleaseTag(tag: string, pkgVersion: string): ReleaseTagCheck {
  if (!PKG_VERSION_RE.test(pkgVersion)) {
    return {
      ok: false,
      message: `package.json version "${pkgVersion}" is not plain semver (expected X.Y.Z).`,
    };
  }

  const match = OAT_TAG_RE.exec(tag);
  if (!match) {
    return {
      ok: false,
      message: `Tag "${tag}" is not allowed. Expected v${pkgVersion} or v${pkgVersion}-oat.N (N is a positive integer).`,
    };
  }

  const [, base, oat] = match;
  if (base !== pkgVersion) {
    return {
      ok: false,
      message: `Tag "${tag}" does not match package.json version ${pkgVersion}. Expected v${pkgVersion}${oat ? `-oat.${oat}` : ""} to use base version ${pkgVersion}.`,
    };
  }

  const label = oat ? `fork oat release ${tag}` : `release ${tag}`;
  return { ok: true, message: `Tag ${label} matches package.json version ${pkgVersion}.` };
}

function isPackageVersion(value: unknown): value is { version: string } {
  return typeof value === "object" && value !== null && "version" in value && typeof value.version === "string";
}

function readPackageVersion(): string {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  if (!isPackageVersion(pkg)) throw new Error("package.json has no string version");
  return pkg.version;
}

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

if (import.meta.main) {
  const tag = arg("--tag") ?? process.env.CI_COMMIT_TAG ?? process.env.GITHUB_REF_NAME;
  const version = arg("--version") ?? readPackageVersion();
  if (!tag) {
    process.stderr.write("Missing release tag. Pass --tag or set CI_COMMIT_TAG/GITHUB_REF_NAME.\n");
    process.exit(1);
  }
  const result = checkReleaseTag(tag, version);
  const out = result.ok ? process.stdout : process.stderr;
  out.write(`${result.message}\n`);
  process.exit(result.ok ? 0 : 1);
}
