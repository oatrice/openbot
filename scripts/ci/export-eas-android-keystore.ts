import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const DEFAULT_API_URL = "https://api.expo.dev/graphql";
const DEFAULT_APP_JSON = "apps/mobile/app.json";

const ANDROID_APP_CREDENTIALS_QUERY = `
query AndroidReleaseKeystoreExport(
  $projectFullName: String!
  $applicationIdentifier: String
  $legacyOnly: Boolean
) {
  app {
    byFullName(fullName: $projectFullName) {
      id
      androidAppCredentials(filter: { applicationIdentifier: $applicationIdentifier, legacyOnly: $legacyOnly }) {
        id
        androidAppBuildCredentialsList {
          id
          isDefault
          isLegacy
          name
          androidKeystore {
            id
            type
            keystore
            keystorePassword
            keyAlias
            keyPassword
            md5CertificateFingerprint
            sha1CertificateFingerprint
            sha256CertificateFingerprint
            createdAt
            updatedAt
          }
        }
      }
    }
  }
}
`;

const appJsonSchema = z.object({
  expo: z.object({
    owner: z.string().min(1),
    slug: z.string().min(1),
    android: z.object({ package: z.string().min(1) }),
  }),
});

const androidKeystoreSchema = z.object({
  keystore: z.string().min(1),
  keystorePassword: z.string(),
  keyAlias: z.string().min(1),
  keyPassword: z.string().nullable().optional(),
  sha256CertificateFingerprint: z.string().nullable().optional(),
});

const buildCredentialsSchema = z.object({
  isDefault: z.boolean(),
  name: z.string().optional(),
  androidKeystore: androidKeystoreSchema.nullable().optional(),
});

const responseSchema = z.object({
  data: z
    .object({
      app: z
        .object({
          byFullName: z
            .object({
              androidAppCredentials: z
                .array(z.object({ androidAppBuildCredentialsList: z.array(buildCredentialsSchema) }))
                .nullable(),
            })
            .nullable(),
        })
        .nullable(),
    })
    .nullable()
    .optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface ExportEasAndroidKeystoreOptions {
  token: string;
  outDir: string;
  appJsonPath?: string;
  apiUrl?: string;
  fetchImpl?: FetchLike;
}

export interface ExportedEasAndroidKeystore {
  keystorePath: string;
  keyAliasPath: string;
  keystorePasswordPath: string;
  keyPasswordPath: string;
  certificateSha256: string;
}

export async function exportEasAndroidKeystore(
  options: ExportEasAndroidKeystoreOptions,
): Promise<ExportedEasAndroidKeystore> {
  if (!options.token) {
    throw new Error("EXPO_TOKEN is required to export the EAS Android keystore.");
  }
  const appJson = appJsonSchema.safeParse(JSON.parse(readFileSync(options.appJsonPath ?? DEFAULT_APP_JSON, "utf8")));
  if (!appJson.success) {
    throw new Error("apps/mobile/app.json has no expo.owner, expo.slug and expo.android.package.");
  }
  const expo = appJson.data.expo;
  const fetchImpl: FetchLike = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(options.apiUrl ?? DEFAULT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.token}`,
      },
      body: JSON.stringify({
        query: ANDROID_APP_CREDENTIALS_QUERY,
        variables: {
          projectFullName: `@${expo.owner}/${expo.slug}`,
          applicationIdentifier: expo.android.package,
          legacyOnly: false,
        },
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Expo GraphQL request failed: ${reason}`);
  }
  if (!response.ok) {
    throw new Error(`Expo GraphQL request failed with HTTP ${response.status}.`);
  }
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("Expo GraphQL returned an unexpected response shape.");
  }
  if (parsed.data.errors && parsed.data.errors.length > 0) {
    throw new Error(`Expo GraphQL error: ${parsed.data.errors.map((entry) => entry.message).join("; ")}`);
  }
  const credentialsLists = parsed.data.data?.app?.byFullName?.androidAppCredentials ?? [];
  const candidates = credentialsLists
    .flatMap((entry) => entry.androidAppBuildCredentialsList)
    .filter((entry) => entry.androidKeystore != null);
  const selected = candidates.find((entry) => entry.isDefault);
  if (!selected?.androidKeystore) {
    throw new Error(
      "No default EAS Android build keystore found for this project; configure default Android build credentials in EAS.",
    );
  }
  const keystore = selected.androidKeystore;
  const keyPassword = keystore.keyPassword || keystore.keystorePassword;
  const decodedKeystore = Buffer.from(keystore.keystore, "base64");
  if (decodedKeystore.length === 0) {
    throw new Error("EAS returned an empty Android keystore.");
  }

  mkdirSync(options.outDir, { recursive: true, mode: 0o700 });
  const keystorePath = join(options.outDir, "upload-keystore.jks");
  const keyAliasPath = join(options.outDir, "key-alias");
  const keystorePasswordPath = join(options.outDir, "keystore.pass");
  const keyPasswordPath = join(options.outDir, "key.pass");
  writeFileSync(keystorePath, decodedKeystore, { mode: 0o600 });
  writeFileSync(keyAliasPath, `${keystore.keyAlias}\n`, { mode: 0o600 });
  writeFileSync(keystorePasswordPath, `${keystore.keystorePassword}\n`, { mode: 0o600 });
  writeFileSync(keyPasswordPath, `${keyPassword}\n`, { mode: 0o600 });
  for (const path of [keystorePath, keyAliasPath, keystorePasswordPath, keyPasswordPath]) {
    chmodSync(path, 0o600);
  }
  return {
    keystorePath,
    keyAliasPath,
    keystorePasswordPath,
    keyPasswordPath,
    certificateSha256: keystore.sha256CertificateFingerprint ?? "",
  };
}

function argValue(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const outDir = argValue(args, "--out-dir");
  if (!outDir) {
    throw new Error("Usage: bun scripts/ci/export-eas-android-keystore.ts --out-dir <dir> [--app-json <path>]");
  }
  const exported = await exportEasAndroidKeystore({
    token: process.env.EXPO_TOKEN ?? "",
    outDir,
    appJsonPath: argValue(args, "--app-json"),
  });
  process.stdout.write(
    `EAS Android keystore exported for APK signing (EAS certificate SHA-256: ${exported.certificateSha256 || "not reported"}).\n`,
  );
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
