import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const DEFAULT_HOST = "api.openbot.run";

export interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (command: string, args: string[]) => CommandResult;

export interface CommandSpec {
  command: string;
  args: string[];
}

export interface ProbeResult {
  host: string;
  resolved: boolean;
  httpStatus: number | null;
  reachable: boolean;
  detail: string;
}

export const FLUSH_COMMANDS: readonly CommandSpec[] = [
  { command: "/usr/bin/dscacheutil", args: ["-flushcache"] },
  { command: "/usr/bin/killall", args: ["-HUP", "mDNSResponder"] },
];

export function runCommand(command: string, args: string[]): CommandResult {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 15_000 });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? result.error?.message ?? "",
  };
}

export function formatSudoCommands(commands: readonly CommandSpec[] = FLUSH_COMMANDS): string[] {
  return commands.map(({ command, args }) => `sudo ${[command, ...args].join(" ")}`);
}

export function canFlush(uid: number): boolean {
  return uid === 0;
}

/**
 * The host is reachable when curl gets any HTTP response. The `/health` path returns 404 on the
 * production edge, and that response still proves that DNS, TLS and HTTP work.
 */
export function probeHost(host: string, runner: CommandRunner = runCommand): ProbeResult {
  const lookup = runner("/usr/bin/dscacheutil", ["-q", "host", "-a", "name", host]);
  const resolved =
    lookup.status === 0 && (lookup.stdout.includes("ip_address:") || lookup.stdout.includes("ipv6_address:"));
  const http = runner("/usr/bin/curl", [
    "-sS",
    "-o",
    "/dev/null",
    "-w",
    "%{http_code}",
    "--max-time",
    "8",
    `https://${host}/health`,
  ]);
  const code = Number.parseInt(http.stdout.trim(), 10);
  const httpStatus = Number.isFinite(code) && code > 0 ? code : null;
  const reachable = http.status === 0 && httpStatus !== null;

  let detail: string;
  if (reachable) {
    detail = `HTTP ${httpStatus} (reachable)`;
  } else if (!resolved) {
    detail = "DNS lookup failed and HTTPS request failed";
  } else {
    detail = `DNS lookup succeeded but HTTPS request failed: ${http.stderr.trim() || "no HTTP response"}`;
  }

  return { host, resolved, httpStatus, reachable, detail };
}

export function renderProbe(result: ProbeResult): string {
  const lines = [
    `dns   ${result.host}: ${result.resolved ? "resolved" : "not resolved"}`,
    `https https://${result.host}/health: ${result.detail}`,
  ];
  if (!result.reachable) {
    lines.push(
      "If DNS cache is stale, ask the owner to confirm in OpenBot, then run these in the owner's Terminal (the owner types the password):",
      ...formatSudoCommands().map((command) => `  ${command}`),
      "Then run the check again.",
    );
  }
  return lines.join("\n");
}

function parseHostArg(argv: string[]): string {
  const index = argv.indexOf("--host");
  const value = index === -1 ? DEFAULT_HOST : (argv[index + 1] ?? "");
  // Require a hostname-like value (letters, digits, dots, hyphens; no leading/trailing dot or hyphen).
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(value)) {
    throw new Error("--host needs a valid host name");
  }
  return value;
}

function hostArg(argv: string[]): string | null {
  try {
    return parseHostArg(argv);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return null;
  }
}

export function runCli(argv: string[], runner: CommandRunner = runCommand, uid = process.getuid?.() ?? 1): 0 | 1 {
  const command = argv[0];
  if (command === "check") {
    const host = hostArg(argv);
    if (host === null) return 1;
    const result = probeHost(host, runner);
    process.stdout.write(`${renderProbe(result)}\n`);
    return result.reachable ? 0 : 1;
  }
  if (command === "commands") {
    process.stdout.write(`${formatSudoCommands().join("\n")}\n`);
    return 0;
  }
  if (command === "flush") {
    // Validate before touching the system: a bad --host must not trigger root flush commands.
    const host = hostArg(argv);
    if (host === null) return 1;
    if (!canFlush(uid)) {
      process.stderr.write(
        [
          "Flush needs root. Do not run sudo from an agent session without the owner's confirmation.",
          "Ask the owner to run these in their own Terminal:",
          ...formatSudoCommands().map((item) => `  ${item}`),
          "",
        ].join("\n"),
      );
      return 1;
    }
    for (const command of FLUSH_COMMANDS) {
      const result = runner(command.command, command.args);
      if (result.status !== 0) {
        process.stderr.write(`Command failed: ${command.command} ${command.args.join(" ")}\n${result.stderr}\n`);
        return 1;
      }
    }
    const probe = probeHost(host, runner);
    process.stdout.write(`${renderProbe(probe)}\n`);
    return probe.reachable ? 0 : 1;
  }
  process.stderr.write(
    [
      "usage: bun scripts/macos-dns-recovery.ts <command>",
      "  check    Read-only DNS and HTTPS check for api.openbot.run",
      "  commands Print the privileged flush commands for the owner",
      "  flush    Run the flush commands (needs root and owner confirmation)",
      "",
    ].join("\n"),
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli(process.argv.slice(2));
}
