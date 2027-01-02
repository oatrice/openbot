# Running Multiple OpenBot-oat Instances

Use `open-instances.sh` to launch multiple isolated `OpenBot-oat.app` instances on macOS without affecting the main `/Applications/OpenBot.app` app.

## Prerequisites

- macOS with `OpenBot-oat.app` installed at `~/Applications/OpenBot-oat.app`.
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

- **`OpenBot-oat app not found`**: Install or extract the latest `OpenBot-oat` release to `~/Applications/OpenBot-oat.app`.
- **Gatekeeper warning on first launch**: Clear quarantine attributes or right-click and choose **Open**:

```bash
xattr -cr ~/Applications/OpenBot-oat.app
```
