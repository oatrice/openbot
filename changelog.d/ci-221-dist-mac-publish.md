### Fixed

- Stop the unsigned macOS build from trying to publish to GitHub on tag pipelines. `dist:mac` passes `--publish never` again (lost in the v0.92.0 sync); the GitLab release job publishes the files.
