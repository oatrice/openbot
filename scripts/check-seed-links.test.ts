// biome-ignore-all lint/nursery/noUnsafeTypeAssertion: a fetch double needs a narrow cast in this test.
import { describe, expect, it } from "vitest";
import { checkDemoLinks, extractDemoLinks, isOkStatus } from "./check-seed-links";

describe("extractDemoLinks", () => {
  it("keeps viewer-facing demo links and drops XML namespace URLs", () => {
    const source = [
      "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      'xmlns="http://www.w3.org/2000/svg"',
      "review the [OpenBot documentation](https://github.com/nightly-labs/openbot#readme)",
      '<a href="https://github.com/nightly-labs/openbot/releases">Release checklist</a>',
    ].join("\n");

    expect(extractDemoLinks(source)).toEqual([
      "https://github.com/nightly-labs/openbot#readme",
      "https://github.com/nightly-labs/openbot/releases",
    ]);
  });

  it("drops trailing prose punctuation", () => {
    expect(extractDemoLinks("Read https://example.com/nope-abc-123.")).toEqual(["https://example.com/nope-abc-123"]);
  });

  it("deduplicates repeated links and ignores malformed ones", () => {
    const source = 'https://openbot.run/docs https://openbot.run/docs "not a url"';
    expect(extractDemoLinks(source)).toEqual(["https://openbot.run/docs"]);
  });
});

describe("isOkStatus", () => {
  it("accepts 2xx and redirects, rejects 4xx/5xx", () => {
    expect(isOkStatus(200)).toBe(true);
    expect(isOkStatus(204)).toBe(true);
    expect(isOkStatus(308)).toBe(true);
    expect(isOkStatus(404)).toBe(false);
    expect(isOkStatus(500)).toBe(false);
  });
});

describe("checkDemoLinks", () => {
  it("marks a 200 response ok", async () => {
    const fake = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    await expect(checkDemoLinks(["https://a.example"], fake)).resolves.toEqual([
      { url: "https://a.example", status: 200, ok: true },
    ]);
  });

  it("reports a 404 as not ok", async () => {
    const fake = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
    await expect(checkDemoLinks(["https://a.example"], fake)).resolves.toEqual([
      { url: "https://a.example", status: 404, ok: false },
    ]);
  });

  it("reports a timeout with no status", async () => {
    const fake = (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch;
    const [result] = await checkDemoLinks(["https://a.example"], fake);
    expect(result?.ok).toBe(false);
    expect(result?.status).toBeNull();
    expect(result?.error).toContain("timed out");
  });
});
