import { CameraView } from "expo-camera";

export interface ScannedPage {
  uri: string;
  source: string;
  outline: number[][] | null;
}

export const documentScannerAvailable = CameraView.isDocumentScannerAvailable === true;

// expo-camera 58 removed the live-detection and document-correction statics,
// so live detection is unavailable and correction degrades to the original page.
export const liveDocumentScanAvailable = false;

export async function scanDocument(): Promise<string[]> {
  if (!documentScannerAvailable) return [];
  const result = await CameraView.scanDocumentAsync({ quality: 0.9 });
  return result?.pages ?? [];
}

export async function straightenPage(uri: string, outline?: number[][]): Promise<ScannedPage> {
  void outline;
  return { uri, source: uri, outline: null };
}

export async function cropPage(source: string, outline: number[][]): Promise<string> {
  void outline;
  return source;
}
