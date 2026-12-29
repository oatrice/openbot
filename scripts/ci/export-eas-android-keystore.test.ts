import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { exportEasAndroidKeystore, type FetchLike } from "./export-eas-android-keystore";

const tempRoots: string[] = [];

function makeAppJson(testRoot: string): string {
  const path = join(testRoot, "app.json");
  writeFileSync(
    path,
    JSON.stringify({
      expo: {
        owner: "oatrice",
        slug: "openbot-oat",
        android: { package: "run.openbot.mobile" },
      },
    }),
  );
  return path;
}

function graphqlResponse(keystore: {
  isDefault: boolean;
  name: string;
  keystore: string;
  keystorePassword: string;
  keyAlias: string;
  keyPassword: string | null;
  sha256CertificateFingerprint: string;
}): Response {
  return new Response(
    JSON.stringify({
      data: {
        app: {
          byFullName: {
            id: "app-1",
            androidAppCredentials: [
              {
                id: "cred-1",
                androidAppBuildCredentialsList: [
                  {
                    id: `build-${keystore.name}`,
                    isDefault: keystore.isDefault,
                    isLegacy: false,
                    name: keystore.name,
                    androidKeystore: {
                      id: "ks-1",
                      type: "JKS",
                      keystore: keystore.keystore,
                      keystorePassword: keystore.keystorePassword,
                      keyAlias: keystore.keyAlias,
                      keyPassword: keystore.keyPassword,
                      md5CertificateFingerprint: "md5",
                      sha1CertificateFingerprint: "sha1",
                      sha256CertificateFingerprint: keystore.sha256CertificateFingerprint,
                      createdAt: "2026-12-28T00:00:00Z",
                      updatedAt: "2026-12-28T00:00:00Z",
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("exportEasAndroidKeystore", () => {
  it("exports the default EAS Android keystore and password files with 0600 permissions", async () => {
    const testRoot = mkdtempSync(join(tmpdir(), "openbot-eas-keystore-test-"));
    tempRoots.push(testRoot);
    const appJsonPath = makeAppJson(testRoot);
    const outDir = join(testRoot, "out");
    let capturedUrl = "";
    let capturedHeaders: HeadersInit | undefined;
    let capturedBody = "";
    const fakeFetch: FetchLike = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = init?.headers;
      capturedBody = String(init?.body ?? "");
      const oldKeystore = Buffer.from("old-keystore").toString("base64");
      const defaultKeystore = Buffer.from("default-keystore-bytes").toString("base64");
      // Put a non-default entry first to prove isDefault wins.
      const response = graphqlResponse({
        isDefault: false,
        name: "old",
        keystore: oldKeystore,
        keystorePassword: "old-pass",
        keyAlias: "old",
        keyPassword: "old-key-pass",
        sha256CertificateFingerprint: "old-cert",
      });
      const payload = await response.json();
      payload.data.app.byFullName.androidAppCredentials[0].androidAppBuildCredentialsList.push({
        id: "build-default",
        isDefault: true,
        isLegacy: false,
        name: "default",
        androidKeystore: {
          id: "ks-2",
          type: "JKS",
          keystore: defaultKeystore,
          keystorePassword: "test-store-pass",
          keyAlias: "upload",
          keyPassword: null,
          md5CertificateFingerprint: "md5",
          sha1CertificateFingerprint: "sha1",
          sha256CertificateFingerprint: "0029384f43ce63e536e63b98cc515b03afb0139f3c196041a81cea08b18fdc85",
          createdAt: "2026-12-28T00:00:00Z",
          updatedAt: "2026-12-28T00:00:00Z",
        },
      });
      return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
    };

    const exported = await exportEasAndroidKeystore({
      token: "expo-test-token",
      outDir,
      appJsonPath,
      fetchImpl: fakeFetch,
    });

    expect(capturedUrl).toBe("https://api.expo.dev/graphql");
    expect(new Headers(capturedHeaders).get("authorization")).toBe("Bearer expo-test-token");
    const request = z
      .object({
        query: z.string(),
        variables: z.object({
          projectFullName: z.string(),
          applicationIdentifier: z.string(),
          legacyOnly: z.boolean(),
        }),
      })
      .parse(JSON.parse(capturedBody));
    expect(request.variables).toEqual({
      projectFullName: "@oatrice/openbot-oat",
      applicationIdentifier: "run.openbot.mobile",
      legacyOnly: false,
    });
    expect(request.query).toContain("androidAppBuildCredentialsList");
    expect(request.query).toContain("keystorePassword");

    expect(exported.certificateSha256).toBe("0029384f43ce63e536e63b98cc515b03afb0139f3c196041a81cea08b18fdc85");
    expect(readFileSync(exported.keystorePath, "utf8")).toBe("default-keystore-bytes");
    expect(readFileSync(exported.keyAliasPath, "utf8")).toBe("upload\n");
    expect(readFileSync(exported.keystorePasswordPath, "utf8")).toBe("test-store-pass\n");
    expect(readFileSync(exported.keyPasswordPath, "utf8")).toBe("test-store-pass\n");
    for (const file of [
      exported.keystorePath,
      exported.keyAliasPath,
      exported.keystorePasswordPath,
      exported.keyPasswordPath,
    ]) {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("does not silently fall back to a non-default keystore", async () => {
    const testRoot = mkdtempSync(join(tmpdir(), "openbot-eas-keystore-test-"));
    tempRoots.push(testRoot);
    const fakeFetch: FetchLike = async () =>
      graphqlResponse({
        isDefault: false,
        name: "old",
        keystore: Buffer.from("old-keystore").toString("base64"),
        keystorePassword: "old-pass",
        keyAlias: "old",
        keyPassword: "old-key-pass",
        sha256CertificateFingerprint: "old-cert",
      });
    await expect(
      exportEasAndroidKeystore({
        token: "expo-test-token",
        outDir: join(testRoot, "out"),
        appJsonPath: makeAppJson(testRoot),
        fetchImpl: fakeFetch,
      }),
    ).rejects.toThrow("No default EAS Android build keystore found");
  });

  it("fails clearly when EXPO_TOKEN is missing and no output directory is created", async () => {
    const testRoot = mkdtempSync(join(tmpdir(), "openbot-eas-keystore-test-"));
    tempRoots.push(testRoot);
    const outDir = join(testRoot, "out");
    await expect(exportEasAndroidKeystore({ token: "", outDir, appJsonPath: makeAppJson(testRoot) })).rejects.toThrow(
      "EXPO_TOKEN is required",
    );
    expect(existsSync(outDir)).toBe(false);
  });

  it("fails with the Expo GraphQL error message when the API rejects the query", async () => {
    const testRoot = mkdtempSync(join(tmpdir(), "openbot-eas-keystore-test-"));
    tempRoots.push(testRoot);
    const fakeFetch: FetchLike = async () =>
      new Response(JSON.stringify({ errors: [{ message: "Not authorized" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await expect(
      exportEasAndroidKeystore({
        token: "expo-test-token",
        outDir: join(testRoot, "out"),
        appJsonPath: makeAppJson(testRoot),
        fetchImpl: fakeFetch,
      }),
    ).rejects.toThrow("Expo GraphQL error: Not authorized");
  });
});
