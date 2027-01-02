const { existsSync } = require("node:fs");
const { join } = require("node:path");
const locales = require("./plugins/native-names.json");

const GOOGLE_SERVICES_FILE = "./google-services.json";

const VARIANTS = {
  default: { name: "OpenBot", package: "run.openbot.mobile" },
  s1: { name: "OpenBot S1", package: "run.openbot.mobile.s1" },
  s2: { name: "OpenBot S2", package: "run.openbot.mobile.s2" },
  s3: { name: "OpenBot S3", package: "run.openbot.mobile.s3" },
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
  const isDefault = variant.package === VARIANTS.default.package;
  const googleServices = isDefault && existsSync(join(__dirname, GOOGLE_SERVICES_FILE));

  return {
    ...config,
    name: variant.name,
    ...(isDefault ? { locales } : {}),
    android: {
      ...config.android,
      package: variant.package,
      ...(versionCode === undefined ? {} : { versionCode }),
      ...(googleServices ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    },
  };
};
