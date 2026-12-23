// @vitest-environment node
import { describe, expect, it } from "vitest";
import { instanceIdFolder } from "./instance-identity";

describe("instanceIdFolder", () => {
  it("uses the data volume root inside a container", () => {
    expect(instanceIdFolder("/data/.config/OpenBot", { home: "/data", container: true })).toBe("/data/OpenBot");
  });

  it("keeps the id next to userData on a desktop", () => {
    expect(instanceIdFolder("/home/me/.config/OpenBot", { home: "/home/me", container: false })).toBe(
      "/home/me/.config/OpenBot/OpenBot",
    );
  });
});
