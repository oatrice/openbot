import { describe, expect, it } from "vitest";
import {
  type CommandResult,
  type CommandRunner,
  canFlush,
  formatSudoCommands,
  probeHost,
  renderProbe,
  runCli,
} from "./macos-dns-recovery";

function ok(stdout: string): CommandResult {
  return { status: 0, stdout, stderr: "" };
}

function fail(stderr: string, status: number | null = 6): CommandResult {
  return { status, stdout: "", stderr };
}

describe("formatSudoCommands", () => {
  it("prints the exact commands the owner runs in Terminal", () => {
    expect(formatSudoCommands()).toEqual([
      "sudo /usr/bin/dscacheutil -flushcache",
      "sudo /usr/bin/killall -HUP mDNSResponder",
    ]);
  });
});

describe("canFlush", () => {
  it("allows only root", () => {
    expect(canFlush(0)).toBe(true);
    expect(canFlush(501)).toBe(false);
  });
});

describe("probeHost", () => {
  it("treats any HTTP response, including 404, as reachable", () => {
    const runner: CommandRunner = (_command, args) =>
      args.includes("host") ? ok("name: api.openbot.run\nip_address: 172.67.136.14\n") : ok("404");
    const result = probeHost("api.openbot.run", runner);
    expect(result.resolved).toBe(true);
    expect(result.httpStatus).toBe(404);
    expect(result.reachable).toBe(true);
    expect(result.detail).toBe("HTTP 404 (reachable)");
    expect(renderProbe(result)).not.toContain("sudo ");
  });

  it("reports a stale cache or network failure and tells the owner which commands to confirm", () => {
    const runner: CommandRunner = () => fail("curl: (6) Could not resolve host: api.openbot.run");
    const result = probeHost("api.openbot.run", runner);
    expect(result.resolved).toBe(false);
    expect(result.httpStatus).toBeNull();
    expect(result.reachable).toBe(false);
    const text = renderProbe(result);
    expect(text).toContain("DNS lookup failed and HTTPS request failed");
    expect(text).toContain("ask the owner to confirm in OpenBot");
    expect(text).toContain("sudo /usr/bin/dscacheutil -flushcache");
    expect(text).toContain("sudo /usr/bin/killall -HUP mDNSResponder");
  });

  it("reports when DNS resolves but HTTPS fails", () => {
    const runner: CommandRunner = (command) =>
      command === "/usr/bin/dscacheutil" ? ok("ip_address: 172.67.136.14\n") : fail("curl: (28) timeout");
    const result = probeHost("api.openbot.run", runner);
    expect(result.resolved).toBe(true);
    expect(result.reachable).toBe(false);
    expect(result.detail).toContain("timeout");
  });

  it("treats curl status 000 as no HTTP status", () => {
    const runner: CommandRunner = (command) =>
      command === "/usr/bin/dscacheutil" ? ok("ip_address: 172.67.136.14\n") : ok("000");
    const result = probeHost("api.openbot.run", runner);
    expect(result.httpStatus).toBeNull();
    expect(result.reachable).toBe(false);
  });
});

describe("runCli", () => {
  it("refuses flush without root and prints owner instructions", () => {
    const calls: string[] = [];
    const runner: CommandRunner = (command) => {
      calls.push(command);
      return ok("");
    };
    expect(runCli(["flush"], runner, 501)).toBe(1);
    expect(calls).toEqual([]);
  });

  it("runs flush as root then probes the host", () => {
    const calls: string[] = [];
    const runner: CommandRunner = (command, args) => {
      calls.push([command, ...args].join(" "));
      if (command === "/usr/bin/curl") return ok("404");
      if (command === "/usr/bin/dscacheutil" && args[0] === "-q") return ok("ip_address: 172.67.136.14\n");
      return ok("");
    };
    expect(runCli(["flush"], runner, 0)).toBe(0);
    expect(calls).toEqual([
      "/usr/bin/dscacheutil -flushcache",
      "/usr/bin/killall -HUP mDNSResponder",
      `/usr/bin/dscacheutil -q host -a name api.openbot.run`,
      `/usr/bin/curl -sS -o /dev/null -w %{http_code} --max-time 8 https://api.openbot.run/health`,
    ]);
  });
});
