import { describe, expect, it } from "vitest";
import { buildReleasePayload } from "./gitlab-release-payload";

describe("buildReleasePayload", () => {
  it("serializes assets.links as an array with the expected keys", () => {
    const payload = JSON.parse(
      buildReleasePayload({
        tag: "v0.88.0-oat.5",
        version: "0.88.0-oat.5",
        notes: "Release notes",
        links: [
          {
            name: "OpenBot-0.88.0-oat.5-arm64.dmg",
            url: "https://gitlab.com/api/v4/projects/1/packages/generic/openbot-macos/0.88.0-oat.5/OpenBot.dmg",
            linkType: "package",
          },
          {
            name: "openbot-android-0.88.0-oat.5.aab",
            url: "https://gitlab.com/api/v4/projects/1/packages/generic/openbot-macos/0.88.0-oat.5/openbot.aab",
            linkType: "package",
          },
        ],
      }),
    );

    expect(payload).toEqual({
      tag_name: "v0.88.0-oat.5",
      name: "OpenBot 0.88.0-oat.5",
      description: "Release notes",
      assets: {
        links: [
          {
            name: "OpenBot-0.88.0-oat.5-arm64.dmg",
            url: "https://gitlab.com/api/v4/projects/1/packages/generic/openbot-macos/0.88.0-oat.5/OpenBot.dmg",
            link_type: "package",
          },
          {
            name: "openbot-android-0.88.0-oat.5.aab",
            url: "https://gitlab.com/api/v4/projects/1/packages/generic/openbot-macos/0.88.0-oat.5/openbot.aab",
            link_type: "package",
          },
        ],
      },
    });
    expect(Array.isArray(payload.assets.links)).toBe(true);
  });
});
