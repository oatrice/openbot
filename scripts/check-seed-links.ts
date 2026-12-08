import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

/**
 * Demo/seed content is shown inside the app, so every link it renders must open a real page for a
 * viewer. XML namespaces embedded in generated OpenXML/SVG fixtures are not viewer-facing links.
 */
const NON_CLICKABLE_HOSTS = new Set(["schemas.openxmlformats.org", "www.w3.org"]);

const URL_PATTERN = /https?:\/\/[^\s"'`)<>\]]+/g;

export interface DemoLinkResult {
  url: string;
  status: number | null;
  ok: boolean;
  error?: string;
}

export function extractDemoLinks(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(URL_PATTERN)) {
    const raw = match[0].replace(/[.,;:!?]+$/, "");
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      continue;
    }
    if (NON_CLICKABLE_HOSTS.has(parsed.hostname)) continue;
    found.add(raw);
  }
  return [...found].sort();
}

export function isOkStatus(status: number): boolean {
  return status >= 200 && status < 400;
}

export async function checkDemoLinks(
  urls: string[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 20_000,
): Promise<DemoLinkResult[]> {
  const results: DemoLinkResult[] = [];
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "openbot-seed-link-check" },
      });
      await response.body?.cancel();
      results.push({ url, status: response.status, ok: isOkStatus(response.status) });
    } catch (error) {
      results.push({ url, status: null, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

async function main(): Promise<void> {
  const argumentIndex = process.argv.indexOf("--file");
  const file = argumentIndex === -1 ? "scripts/seed-dev-state.ts" : (process.argv[argumentIndex + 1] ?? "");
  if (!file) throw new Error("--file needs a path");
  const source = await readFile(file, "utf8");
  const links = extractDemoLinks(source);
  if (links.length === 0) {
    process.stderr.write(`No demo links found in ${file}\n`);
    process.exitCode = 1;
    return;
  }
  const results = await checkDemoLinks(links);
  let failed = 0;
  for (const result of results) {
    if (result.ok) process.stdout.write(`ok   ${result.status} ${result.url}\n`);
    else {
      failed += 1;
      process.stderr.write(`FAIL ${result.status ?? result.error} ${result.url}\n`);
    }
  }
  process.stdout.write(`\n${results.length - failed}/${results.length} demo links reachable in ${file}\n`);
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
