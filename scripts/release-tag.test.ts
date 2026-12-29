import { describe, expect, it } from "vitest";
import { checkReleaseTag } from "./release-tag";

describe("checkReleaseTag", () => {
  it("accepts exact release tag matching package version", () => {
    expect(checkReleaseTag("v0.96.3", "0.96.3")).toEqual({
      ok: true,
      message: "Tag release v0.96.3 matches package.json version 0.96.3.",
    });
  });

  it("accepts fork oat release tag with positive integer suffix", () => {
    expect(checkReleaseTag("v0.96.3-oat.1", "0.96.3")).toEqual({
      ok: true,
      message: "Tag fork oat release v0.96.3-oat.1 matches package.json version 0.96.3.",
    });
    expect(checkReleaseTag("v0.96.3-oat.2", "0.96.3").ok).toBe(true);
    expect(checkReleaseTag("v0.96.3-oat.10", "0.96.3").ok).toBe(true);
  });

  it("rejects tag that does not match package base version", () => {
    const result = checkReleaseTag("v0.96.2-oat.1", "0.96.3");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("does not match package.json version 0.96.3");
  });

  it("rejects non-oat suffixes and malformed oat suffixes", () => {
    for (const tag of [
      "v0.96.3-oat.0",
      "v0.96.3-oat.01",
      "v0.96.3-oat.1.2",
      "v0.96.3-oat.",
      "v0.96.3-oat",
      "v0.96.3-beta.1",
      "v0.96.3-rc.1",
      "0.96.3-oat.1",
      "v0.96.3-oat.-1",
      "v0.96.3-oat.1a",
    ]) {
      expect(checkReleaseTag(tag, "0.96.3").ok, tag).toBe(false);
    }
  });

  it("rejects when package version is not plain semver", () => {
    const result = checkReleaseTag("v0.96.3-oat.1", "0.96.3-oat.1");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("not plain semver");
  });
});
