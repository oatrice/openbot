import { describe, expect, it } from "vitest";
import { extractDemoLinks, isOkStatus } from "./check-seed-links";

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
