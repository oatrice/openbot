import { describe, expect, it } from "vitest";
import { isForkRelease, isNewerRelease } from "./release-version";

describe("isForkRelease", () => {
  it("accepts this fork's oat prerelease", () => {
    expect(isForkRelease("0.85.0-oat.3")).toBe(true);
    expect(isForkRelease("0.86.0-oat.1")).toBe(true);
    expect(isForkRelease("0.85.0-OAT.3")).toBe(true);
    expect(isForkRelease("0.85.0-oat.3+build.7")).toBe(true);
  });

  it("rejects upstream releases and plain versions", () => {
    expect(isForkRelease("0.86.1")).toBe(false);
    expect(isForkRelease("0.85.0")).toBe(false);
    expect(isForkRelease("not-a-version")).toBe(false);
  });

  it("does not treat a different prerelease as the fork", () => {
    expect(isForkRelease("0.86.0-beta.1")).toBe(false);
  });

  it("keeps semver ordering for fork candidates", () => {
    expect(isNewerRelease("0.86.0-oat.1", "0.85.0-oat.3")).toBe(true);
    expect(isNewerRelease("0.85.0-oat.3", "0.85.0-oat.3")).toBe(false);
  });
});
