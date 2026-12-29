import { describe, expect, it } from "vitest";
import { applyMobileExpoIdentity, FORK_EXPO_IDENTITY, mobileExpoIdentityProblems } from "./mobile-expo-identity";

function base() {
  return {
    expo: {
      name: "OpenBot",
      slug: "openbot",
      owner: "openbot",
      extra: { router: {}, eas: { projectId: "eeec730f-c8f4-42c0-a750-64df8af14940" } },
    },
  };
}

describe("mobileExpoIdentityProblems", () => {
  it("accepts fork Expo identity", () => {
    expect(
      mobileExpoIdentityProblems({
        expo: {
          slug: FORK_EXPO_IDENTITY.slug,
          owner: FORK_EXPO_IDENTITY.owner,
          extra: { eas: { projectId: FORK_EXPO_IDENTITY.easProjectId } },
        },
      }),
    ).toEqual([]);
  });

  it("reports upstream drift for owner/slug/projectId", () => {
    const problems = mobileExpoIdentityProblems(base());
    expect(problems).toHaveLength(3);
    expect(problems.join("\n")).toContain('expo.owner must be "oatrice"');
    expect(problems.join("\n")).toContain('expo.slug must be "openbot-oat"');
    expect(problems.join("\n")).toContain(FORK_EXPO_IDENTITY.easProjectId);
  });

  it("reports missing identity fields", () => {
    expect(mobileExpoIdentityProblems({ expo: { name: "OpenBot" } })).toHaveLength(3);
  });
});

describe("applyMobileExpoIdentity", () => {
  it("restores fork identity without dropping unrelated fields", () => {
    const next = applyMobileExpoIdentity(base());
    expect(next.expo?.owner).toBe("oatrice");
    expect(next.expo?.slug).toBe("openbot-oat");
    expect(next.expo?.extra?.eas?.projectId).toBe("6e2422f7-62f6-468a-96ce-0cdc6c3dd5c2");
    expect(next.expo?.name).toBe("OpenBot");
    expect(next.expo?.extra?.router).toEqual({});
  });

  it("is idempotent when already correct", () => {
    const fixed = applyMobileExpoIdentity(base());
    expect(applyMobileExpoIdentity(fixed)).toEqual(fixed);
  });
});
