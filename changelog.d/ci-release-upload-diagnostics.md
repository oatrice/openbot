### Fixed

- `release:create` no longer prefixes the API URL twice when uploading release assets; the doubled URL caused the HTTP 400 upload failure. It now streams uploads from disk with an explicit content type and reports response headers and body details on failure.
- `release:create` now finds the previous tag in release notes (the tags API rejected `order_by=created`).
