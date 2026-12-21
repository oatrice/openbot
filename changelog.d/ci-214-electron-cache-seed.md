### Fixed

- Stop the macOS build from hanging when the Electron download from GitHub stalls. The job now puts the Electron zip and its checksums in the local cache first, so electron-builder does not request them again.
