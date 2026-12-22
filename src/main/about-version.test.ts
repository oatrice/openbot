import { describe, expect, it } from "vitest";
import { aboutVersion } from "./about-version";

describe("aboutVersion", () => {
  it("reports the running app version in a packaged build", () => {
    expect(aboutVersion({ packaged: true, runtimeVersion: "0.92.0-oat.2", bundledVersion: "0.94.0-oat.1" })).toBe(
      "0.92.0-oat.2",
    );
  });

  it("names the app version instead of the Electron runtime version in development", () => {
    expect(aboutVersion({ packaged: false, runtimeVersion: "45.8.1", bundledVersion: "0.94.0-oat.1" })).toBe(
      "0.94.0-oat.1",
    );
  });
});
