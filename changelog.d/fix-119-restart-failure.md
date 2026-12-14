### Fixed

- A failed restart to install an update now shows the specific cause (for example a sibling
  OpenBot session or an AppImage problem) in Settings and in the restart toast instead of only
  the generic failure text, and the update stays in a truthful ready state that shows that cause
  with a working retry. Fork builds also refuse upstream candidates as soon as the download
  finishes.
