# macOS DNS cache recovery

The OpenBot desktop app connects to `api.openbot.run` for WebRTC session tickets. macOS can keep a
stale DNS entry in `mDNSResponder` after the network changes (VPN, Tailscale exit node, Wi-Fi
switch). The app then logs `TypeError: fetch failed`, and `curl` reports `Could not resolve host:
api.openbot.run`.

Flushing the macOS DNS cache is the fix for a stale local cache. It is not a server fix and it does
not repair a broken network path. Check that the network works first.

## Check before you flush

Run the read-only check:

```sh
bun scripts/macos-dns-recovery.ts check
```

The check resolves `api.openbot.run` with `dscacheutil` and requests
`https://api.openbot.run/health` with `curl`. Any HTTP status means the host is reachable:
production returns `404` on `/health`, and that response still proves that DNS, TLS and HTTP work.

To check another host, add `--host <name>`.

If the check prints `HTTP ... (reachable)`, stop. Do not flush the cache. If it prints the flush
commands, the app may have a stale cache or the network may be down.

## Flush with owner approval

The flush commands need `root`. An agent must not run `sudo` and must not ask for the owner's
password in chat. Get the owner's confirmation in OpenBot first, then let the owner run the commands
in their own Terminal and type the password:

```sh
sudo /usr/bin/dscacheutil -flushcache
sudo /usr/bin/killall -HUP mDNSResponder
```

Print the commands again at any time:

```sh
bun scripts/macos-dns-recovery.ts commands
```

After the commands succeed, run the check again:

```sh
bun scripts/macos-dns-recovery.ts check
```

## Flush command for root sessions

`bun scripts/macos-dns-recovery.ts flush` runs the two flush commands and then the check. It refuses
to run when the user ID is not `0`, so a normal user cannot trigger it by accident. Run it only in
a root shell that the owner opened and approved. It does not call `sudo` itself.

## When the check still fails

- If DNS resolves and HTTPS fails, the stale-cache theory is weak. Check the network, firewall and
  proxy path.
- If DNS does not resolve, compare `scutil --dns` with the resolver for the active network. A
  different DNS server from DHCP, Tailscale or a VPN profile can return no answer.
- Flushing does not install a background service. A LaunchAgent or NetworkChange watcher needs a
  separate design and the owner's approval before installation.
