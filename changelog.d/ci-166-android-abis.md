### Changed

- Compile only arm64-v8a for the Android app on normal CI runs. Version tag builds keep all four ABIs, and the release step checks the artifact before it publishes.
