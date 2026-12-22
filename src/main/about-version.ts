export interface AboutVersionInput {
  packaged: boolean;
  runtimeVersion: string;
  bundledVersion: string;
}

/**
 * The About dialog reports the Electron runtime version while the app runs
 * unpackaged, so in development it names the version baked in from
 * package.json instead. Packaged builds keep reporting app.getVersion().
 */
export function aboutVersion({ packaged, runtimeVersion, bundledVersion }: AboutVersionInput): string {
  return packaged ? runtimeVersion : bundledVersion;
}
