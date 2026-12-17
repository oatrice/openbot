### Fixed

- `release:create` now finds the previous tag in release notes (the tags API rejected `order_by=created`) and reports response headers and body details when an upload fails. Uploads stream from disk with an explicit content type instead of loading the whole file into memory.
