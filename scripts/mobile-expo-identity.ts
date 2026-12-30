import { readFileSync, writeFileSync } from "node:fs";

export const MOBILE_APP_JSON_PATH = "apps/mobile/app.json";

export const FORK_EXPO_IDENTITY = {
  owner: "oatrice",
  slug: "openbot-oat",
  easProjectId: "6e2422f7-62f6-468a-96ce-0cdc6c3dd5c2",
} as const;

export interface MobileAppJson {
  expo?: { owner?: string; slug?: string; extra?: { eas?: { projectId?: string } } };
}

function isObj(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type JsonValue = string | number | boolean | null | object;

function get(value: unknown, key: string): JsonValue | undefined {
  if (!isObj(value)) return undefined;
  for (const [k, v] of Object.entries(value)) {
    if (k === key) {
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean" || isObj(v)) return v;
      return undefined;
    }
  }
  return undefined;
}

function set(value: unknown, key: string, next: unknown): Record<string, JsonValue | undefined> {
  const entries = isObj(value) ? Object.entries(value) : [];
  return { ...Object.fromEntries(entries), [key]: next };
}

function readAppJson(path: string): { raw: string; parsed: object } {
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw);
  if (!isObj(parsed)) throw new Error(`${path} is not a JSON object`);
  return { raw, parsed };
}

export function mobileExpoIdentityProblems(parsed: object, expected = FORK_EXPO_IDENTITY): string[] {
  const expo = get(parsed, "expo");
  const extra = get(expo, "extra");
  const eas = get(extra, "eas");
  const owner = get(expo, "owner");
  const slug = get(expo, "slug");
  const projectId = get(eas, "projectId");

  const problems: string[] = [];
  if (owner !== expected.owner) {
    problems.push(`expo.owner must be "${expected.owner}" (found ${JSON.stringify(owner)})`);
  }
  if (slug !== expected.slug) {
    problems.push(`expo.slug must be "${expected.slug}" (found ${JSON.stringify(slug)})`);
  }
  if (projectId !== expected.easProjectId) {
    problems.push(`expo.extra.eas.projectId must be "${expected.easProjectId}" (found ${JSON.stringify(projectId)})`);
  }
  return problems;
}

export function applyMobileExpoIdentity<T extends object>(parsed: T, expected = FORK_EXPO_IDENTITY): T {
  const expo = get(parsed, "expo");
  const extra = get(expo, "extra");
  const eas = get(extra, "eas");
  const nextEas = set(eas, "projectId", expected.easProjectId);
  const nextExtra = set(extra, "eas", nextEas);
  let nextExpo = set(expo, "owner", expected.owner);
  nextExpo = set(nextExpo, "slug", expected.slug);
  nextExpo = set(nextExpo, "extra", nextExtra);
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: preserves caller object shape
  return set(parsed, "expo", nextExpo) as T;
}

function usage(): never {
  process.stderr.write("Usage: bun scripts/mobile-expo-identity.ts [--check|--apply] [--path apps/mobile/app.json]\n");
  process.exit(1);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const check = args.includes("--check") || !apply;
  if (args.includes("--apply") && args.includes("--check")) usage();
  const pathIdx = args.indexOf("--path");
  const path = pathIdx === -1 ? MOBILE_APP_JSON_PATH : args[pathIdx + 1];
  if (!path) usage();

  const { raw, parsed } = readAppJson(path);
  const problems = mobileExpoIdentityProblems(parsed);

  if (apply) {
    if (problems.length === 0) {
      process.stdout.write(`Mobile Expo identity already matches fork values in ${path}.\n`);
      process.exit(0);
    }
    const next = `${JSON.stringify(applyMobileExpoIdentity(parsed), null, 2)}\n`;
    if (next !== raw) writeFileSync(path, next);
    process.stdout.write(`Applied fork Expo identity to ${path}:\n`);
    for (const problem of problems) process.stdout.write(`- ${problem}\n`);
    process.exit(0);
  }

  if (!check) usage();
  if (problems.length > 0) {
    process.stderr.write(`Mobile Expo identity drift detected in ${path}:\n`);
    for (const problem of problems) process.stderr.write(`- ${problem}\n`);
    process.stderr.write("Run: bun scripts/mobile-expo-identity.ts --apply\n");
    process.exit(1);
  }
  process.stdout.write(`Mobile Expo identity matches fork values in ${path}.\n`);
}
