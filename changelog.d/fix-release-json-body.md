### Fixed

- `release:create` now sends the release payload as JSON so GitLab accepts the `assets.links` array (form-encoded `assets[links][0]` was rejected with "assets[links] is invalid").
