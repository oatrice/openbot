# Running Multiple OpenBot-oat Instances

Use `open-instances.sh` to launch and update multiple isolated `OpenBot-oat.app` instances on macOS without affecting the main `/Applications/OpenBot.app` app.

## Prerequisites

- macOS with `OpenBot-oat.app` installed at `~/Applications/OpenBot-oat.app` (or a downloaded `OpenBot-*-oat.*-arm64.zip` release).
- Executable permission on `open-instances.sh`:

```bash
chmod +x open-instances.sh
```

## Usage

Launch the default 3 instances:

```bash
./open-instances.sh
```

Launch a specific number of instances (for example, 2):

```bash
./open-instances.sh 2
```

Update from a specific downloaded `.zip` and launch 3 instances:

```bash
./open-instances.sh --update ~/Downloads/OpenBot-0.96.3-oat.11-arm64.zip
```

Update from the newest `OpenBot-*-oat.*-arm64.zip` in `~/Downloads` and launch instances:

```bash
./open-instances.sh --update-latest
```

Show help:

```bash
./open-instances.sh --help
```

## What `--update` and `--update-latest` do

1. Close running `OpenBot-oat.app` instances (the main `/Applications/OpenBot.app` is untouched).
2. Extract the `.zip` into a temporary directory.
3. Replace `~/Applications/OpenBot-oat.app`.
4. Clear Gatekeeper quarantine attributes with `xattr -cr`.
5. Print the installed version and launch the requested number of instances.

## Profiles

Each instance uses its own `--user-data-dir` under `~/Library/Application Support/`:

| Instance | Profile directory |
| --- | --- |
| 1 | `~/Library/Application Support/OpenBot-rc1-copy` |
| 2 | `~/Library/Application Support/OpenBot-rc1-copy2` |
| 3 | `~/Library/Application Support/OpenBot-rc1-copy3` |
| N (`N >= 2`) | `~/Library/Application Support/OpenBot-rc1-copyN` |

If an instance with that profile is already running, the script skips it and prints a message instead of opening a duplicate window.

## Troubleshooting

- **`OpenBot-oat app not found`**: Run `./open-instances.sh --update <path-to-zip>` or `./open-instances.sh --update-latest`.
- **`No OpenBot-*-oat.*-arm64.zip found`**: Download the latest release zip into `~/Downloads` or pass the file path to `--update`.
- **Gatekeeper warning on first launch**: Clear quarantine attributes or right-click and choose **Open**:

```bash
xattr -cr ~/Applications/OpenBot-oat.app
```
