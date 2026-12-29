import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = process.cwd();
const scriptPath = join(root, "scripts/ci/android-universal-apk.sh");
const allAbis = ["armeabi-v7a", "arm64-v8a", "x86", "x86_64"] as const;
const aabDigest = `${"AA:".repeat(31)}BB`;
const apkDigest = `${"aa".repeat(31)}bb`;
const tempRoots: string[] = [];

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function createZip(path: string, entries: readonly string[]): void {
  const script = [
    "import sys, zipfile",
    'with zipfile.ZipFile(sys.argv[1], "w") as archive:',
    "    for name in sys.argv[2:]:",
    '        archive.writestr(name, "x")',
  ].join("\n");
  const result = spawnSync("python3", ["-c", script, path, ...entries], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
}

function makeFixture(): {
  testRoot: string;
  env: NodeJS.ProcessEnv;
  aab: string;
  argsLog: string;
  outDir: string;
} {
  const testRoot = mkdtempSync(join(tmpdir(), "openbot-universal-apk-test-"));
  tempRoots.push(testRoot);
  const binDir = join(testRoot, "bin");
  const toolsDir = join(testRoot, "tools");
  const sdkDir = join(testRoot, "sdk");
  const buildToolsDir = join(sdkDir, "build-tools", "36.0.0");
  const outDir = join(testRoot, "out");
  mkdirSync(binDir);
  mkdirSync(toolsDir);
  mkdirSync(buildToolsDir, { recursive: true });
  mkdirSync(outDir);

  writeFileSync(join(toolsDir, "bundletool-all-1.18.3.jar"), "stub bundletool");
  const keystore = join(testRoot, "upload-keystore.jks");
  writeFileSync(keystore, "stub keystore");
  const argsLog = join(testRoot, "args.log");
  const sha256 = ["/usr/bin/sha256sum", "/bin/sha256sum"].find((candidate) => existsSync(candidate));
  if (!sha256) throw new Error("sha256sum is required for this test");

  writeExecutable(
    join(binDir, "sha256sum"),
    `#!/usr/bin/env bash
if [ "\${1:-}" = "-c" ]; then
  cat >/dev/null
  echo "OK"
  exit 0
fi
exec ${sha256} "$@"
`,
  );
  writeExecutable(
    join(binDir, "keytool"),
    `#!/usr/bin/env bash
cat <<'OUT'
Signer #1:

Certificate #1:
Owner: CN=Test
Certificate fingerprints:
         SHA256: ${aabDigest}
Signature algorithm name: SHA256withRSA
OUT
`,
  );
  writeExecutable(
    join(buildToolsDir, "apksigner"),
    `#!/usr/bin/env bash
echo "Signer #1 certificate DN: CN=Test"
echo "Signer #1 certificate SHA-256 digest: \${FAKE_APK_CERT:-${apkDigest}}"
`,
  );
  writeExecutable(
    join(binDir, "java"),
    `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$@" > "$FAKE_ARGS_LOG"
out=""
for arg in "$@"; do
  case "$arg" in
    --output=*) out="\${arg#--output=}" ;;
  esac
done
[ -n "$out" ] || exit 2
python3 - "$out" <<'PY'
import io, os, sys, zipfile

abis = [abi for abi in os.environ.get("FAKE_APK_ABIS", "armeabi-v7a,arm64-v8a,x86,x86_64").split(",") if abi]
apk = io.BytesIO()
with zipfile.ZipFile(apk, "w") as archive:
    for abi in abis:
        archive.writestr(f"lib/{abi}/libfake.so", b"x")
with zipfile.ZipFile(sys.argv[1], "w") as archive:
    archive.writestr("universal.apk", apk.getvalue())
    archive.writestr("toc.pb", b"")
PY
`,
  );

  const aab = join(testRoot, "openbot-android.aab");
  // AAB bundles keep native libraries inside the module directory (base/lib/...).
  createZip(aab, [
    ...allAbis.map((abi) => `base/lib/${abi}/libfake.so`),
    "base/manifest/AndroidManifest.xml",
    "META-INF/CERT.RSA",
  ]);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH ?? ""}`,
    ANDROID_HOME: sdkDir,
    ANDROID_TOOLS_DIR: toolsDir,
    ANDROID_KEYSTORE_PATH: keystore,
    ANDROID_KEY_ALIAS: "upload",
    ANDROID_KEYSTORE_PASSWORD: "super-secret-ks-pass",
    ANDROID_KEY_PASSWORD: "super-secret-key-pass",
    REQUIRE_ANDROID_ABIS: allAbis.join(","),
    FAKE_ARGS_LOG: argsLog,
  };
  delete env.JAVA_HOME;
  return { testRoot, env, aab, argsLog, outDir };
}

afterEach(() => {
  for (const testRoot of tempRoots.splice(0)) rmSync(testRoot, { recursive: true, force: true });
});

describe("android-universal-apk.sh", () => {
  it("reads AAB base/lib ABIs and signs a universal APK without exposing passwords in argv", () => {
    const fixture = makeFixture();
    const output = join(fixture.outDir, "openbot-android.apk");
    const result = spawnSync("bash", [scriptPath, fixture.aab, output], {
      env: fixture.env,
      encoding: "utf8",
      timeout: 15_000,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(output)).toBe(true);
    expect(result.stdout).toContain("Signing certificate check: OK (APK matches AAB)");
    expect(result.stdout).toContain("Required ABIs present: arm64-v8a armeabi-v7a x86 x86_64");
    const args = readFileSync(fixture.argsLog, "utf8");
    expect(args).toContain("--mode=universal");
    expect(args).toContain("--ks-key-alias=upload");
    expect(args).toContain("--ks-pass=file:");
    expect(args).toContain("--key-pass=file:");
    for (const secret of ["super-secret-ks-pass", "super-secret-key-pass"]) {
      expect(args).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
      expect(result.stderr).not.toContain(secret);
    }
  });

  it("reads alias and passwords from secret files without putting them in argv or logs", () => {
    const fixture = makeFixture();
    const aliasFile = join(fixture.testRoot, "key-alias");
    const storePassFile = join(fixture.testRoot, "keystore.pass");
    const keyPassFile = join(fixture.testRoot, "key.pass");
    writeFileSync(aliasFile, "upload\n", { mode: 0o600 });
    writeFileSync(storePassFile, "file-secret-store-pass\n", { mode: 0o600 });
    writeFileSync(keyPassFile, "file-secret-key-pass\n", { mode: 0o600 });
    const env: NodeJS.ProcessEnv = {
      ...fixture.env,
      ANDROID_KEY_ALIAS_FILE: aliasFile,
      ANDROID_KEYSTORE_PASSWORD_FILE: storePassFile,
      ANDROID_KEY_PASSWORD_FILE: keyPassFile,
    };
    delete env.ANDROID_KEY_ALIAS;
    delete env.ANDROID_KEYSTORE_PASSWORD;
    delete env.ANDROID_KEY_PASSWORD;
    const output = join(fixture.outDir, "openbot-android.apk");
    const result = spawnSync("bash", [scriptPath, fixture.aab, output], {
      env,
      encoding: "utf8",
      timeout: 15_000,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(output)).toBe(true);
    const args = readFileSync(fixture.argsLog, "utf8");
    expect(args).toContain("--ks-key-alias=upload");
    for (const secret of ["file-secret-store-pass", "file-secret-key-pass"]) {
      expect(args).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
      expect(result.stderr).not.toContain(secret);
    }
  });

  it("rejects an APK signed with a different certificate", () => {
    const fixture = makeFixture();
    const output = join(fixture.outDir, "openbot-android.apk");
    const result = spawnSync("bash", [scriptPath, fixture.aab, output], {
      env: { ...fixture.env, FAKE_APK_CERT: "cc".repeat(32) },
      encoding: "utf8",
      timeout: 15_000,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("does not match AAB signing certificate");
    expect(existsSync(output)).toBe(false);
  });

  it("rejects a universal APK missing a required ABI", () => {
    const fixture = makeFixture();
    const output = join(fixture.outDir, "openbot-android.apk");
    const result = spawnSync("bash", [scriptPath, fixture.aab, output], {
      env: { ...fixture.env, FAKE_APK_ABIS: "armeabi-v7a,arm64-v8a,x86" },
      encoding: "utf8",
      timeout: 15_000,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("missing required ABI(s): x86_64");
    expect(existsSync(output)).toBe(false);
  });
});
