const { existsSync } = require("node:fs");
const { join } = require("node:path");

// Android notifications come through Firebase Cloud Messaging, which needs the Firebase file of the
// app. The file is optional, so the app builds before the Firebase project exists, and such a build
// gets no notifications on Android. The file has public identifiers only; the account service has the
// key that sends.
const GOOGLE_SERVICES_FILE = "./google-services.json";

// The default package is the one on Google Play. The three `one`, `two`, `three` packages are
// separate installs for one phone, each with its own data, so each can stay joined to its own server.
// Android allows them side by side because the package name differs; Google Play cannot update them.
const VARIANTS = {
  default: { name: "OpenBot", package: "run.openbot.mobile" },
  one: { name: "OpenBot 1", package: "run.openbot.mobile.one" },
  two: { name: "OpenBot 2", package: "run.openbot.mobile.two" },
  three: { name: "OpenBot 3", package: "run.openbot.mobile.three" },
};

function readVariant() {
  const name = process.env.OPENBOT_APP_VARIANT ?? "default";
  if (!Object.hasOwn(VARIANTS, name)) {
    throw new Error(`OPENBOT_APP_VARIANT must be one of ${Object.keys(VARIANTS).join(", ")}; got "${name}".`);
  }
  return VARIANTS[name];
}

function readVersionCode() {
  const raw = process.env.OPENBOT_ANDROID_VERSION_CODE;
  if (raw === undefined || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`OPENBOT_ANDROID_VERSION_CODE must be a positive integer; got "${raw}".`);
  }
  return value;
}

/** @param {{ config: import('expo/config').ExpoConfig }} context */
module.exports = ({ config }) => {
  const variant = readVariant();
  const versionCode = readVersionCode();
  // The Firebase file names only the Play package, so a build with another package would fail the
  // google-services check. Those builds run without push notifications until each package is added
  // to the Firebase project.
  const googleServices =
    variant.package === VARIANTS.default.package && existsSync(join(__dirname, GOOGLE_SERVICES_FILE));

  return {
    ...config,
    name: variant.name,
    android: {
      ...config.android,
      package: variant.package,
      ...(versionCode === undefined ? {} : { versionCode }),
      ...(googleServices ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    },
  };
};
