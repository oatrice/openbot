import { describe, expect, it } from "vitest";
import { inAppLinkRoute } from "./link-fallback";

const web = { serverRemote: false, browserEnabled: true, relayableSignIn: false };

describe("inAppLinkRoute", () => {
  it("routes a relayable sign-in link through external relay even on a remote server", () => {
    expect(
      inAppLinkRoute("https://example.com/sign-in", { ...web, serverRemote: true, relayableSignIn: true }),
    ).toEqual({
      kind: "sign-in",
    });
  });

  it("uses the remote fallback on connected servers", () => {
    expect(inAppLinkRoute("https://example.com", { ...web, serverRemote: true })).toEqual({
      kind: "external",
      fallback: "chat.link.fallback.remote",
    });
  });

  it("uses the disabled fallback when the OpenBot browser is off", () => {
    expect(inAppLinkRoute("https://example.com", { ...web, browserEnabled: false })).toEqual({
      kind: "external",
      fallback: "chat.link.fallback.disabled",
    });
  });

  it("uses the unsupported fallback for non-web schemes", () => {
    expect(inAppLinkRoute("mailto:hello@openbot.run", web)).toEqual({
      kind: "external",
      fallback: "chat.link.fallback.unsupported",
    });
  });

  it("opens web links in the in-app browser when available", () => {
    expect(inAppLinkRoute("https://example.com", web)).toEqual({ kind: "browser" });
  });
});
