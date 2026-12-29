import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { download, downloadToFile, type FetchLike, formatUrlForLog } from "./runtime-install";

async function withTestHttpServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Expected TCP address from local test HTTP server.");
  }
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
    });
  }
}

describe("runtime-install download", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  it("redacts query strings, fragments, and credentials in logged URLs", () => {
    expect(
      formatUrlForLog(
        "https://user:secret@objects.githubusercontent.com/github-production-release-asset/123?X-Amz-Signature=abc#part",
      ),
    ).toBe("https://objects.githubusercontent.com/github-production-release-asset/123");
    expect(formatUrlForLog("not a url")).toBe("<invalid-url>");
  });

  it("retries transient HTTP 503 and 429 responses with linear backoff and returns bytes", async () => {
    const statuses = [503, 429, 200];
    let calls = 0;
    const delays: number[] = [];

    const fakeFetch: FetchLike = async () => {
      const status = statuses[calls] ?? 200;
      calls += 1;
      if (status !== 200) {
        return new Response("busy", { status });
      }
      return new Response(Uint8Array.from([10, 20, 30, 40]), { status: 200 });
    };

    const result = await download(fakeFetch, "https://example.com/runtime.tar.gz", "Test runtime", {
      attempts: 4,
      retryDelayMs: 250,
      sleepImpl: async (ms) => {
        delays.push(ms);
      },
    });

    expect(calls).toBe(3);
    expect(delays).toEqual([250, 500]);
    expect(Array.from(result)).toEqual([10, 20, 30, 40]);
  });

  it("fails immediately without retrying on non-retryable HTTP 404", async () => {
    let calls = 0;
    const delays: number[] = [];

    const fakeFetch: FetchLike = async () => {
      calls += 1;
      return new Response("missing", { status: 404 });
    };

    await expect(
      download(fakeFetch, "https://example.com/missing.tar.gz", "Missing asset", {
        attempts: 5,
        sleepImpl: async (ms) => {
          delays.push(ms);
        },
      }),
    ).rejects.toThrow("Missing asset download failed with HTTP 404.");

    expect(calls).toBe(1);
    expect(delays).toEqual([]);
  });

  it("aborts and retries when response headers exceed connectTimeoutMs", async () => {
    let calls = 0;
    const delays: number[] = [];

    const fakeFetch: FetchLike = async (_input, init) => {
      calls += 1;
      if (calls === 1) {
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              reject(init.signal?.reason ?? new Error("aborted"));
            },
            { once: true },
          );
        });
      }
      return new Response("recovered-after-connect-timeout", { status: 200 });
    };

    const result = await download(fakeFetch, "https://example.com/slow-headers.bin", "Slow header asset", {
      attempts: 2,
      connectTimeoutMs: 25,
      maxTimeMs: 500,
      stallTimeoutMs: 200,
      retryDelayMs: 10,
      sleepImpl: async (ms) => {
        delays.push(ms);
      },
    });

    expect(calls).toBe(2);
    expect(delays).toEqual([10]);
    expect(result.toString("utf8")).toBe("recovered-after-connect-timeout");
  });

  it("aborts and retries when body stream stalls mid-transfer beyond stallTimeoutMs", async () => {
    let calls = 0;
    const delays: number[] = [];

    const fakeFetch: FetchLike = async () => {
      calls += 1;
      if (calls === 1) {
        const stalledStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(Buffer.from("partial-"));
          },
        });
        return new Response(stalledStream, { status: 200 });
      }
      return new Response("complete-stream-payload", { status: 200 });
    };

    const result = await download(fakeFetch, "https://example.com/stalled.tar.gz", "Stalled stream asset", {
      attempts: 3,
      connectTimeoutMs: 200,
      maxTimeMs: 1_000,
      stallTimeoutMs: 30,
      retryDelayMs: 15,
      sleepImpl: async (ms) => {
        delays.push(ms);
      },
    });

    expect(calls).toBe(2);
    expect(delays).toEqual([15]);
    expect(result.toString("utf8")).toBe("complete-stream-payload");
  });

  it("downloads to a file via curl fast-path with retries on 500 and fast-fail on 404", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openbot-runtime-install-test-"));
    tempDirs.push(dir);
    let okAttempts = 0;
    let missingAttempts = 0;

    await withTestHttpServer(
      (req, res) => {
        if (req.url === "/missing") {
          missingAttempts += 1;
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("not found");
          return;
        }
        okAttempts += 1;
        if (okAttempts === 1) {
          res.writeHead(502, { "Content-Type": "text/plain" });
          res.end("bad gateway");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end("voice-model-bytes");
      },
      async (baseUrl) => {
        const destination = join(dir, "nested", "model.onnx");
        const delays: number[] = [];
        const size = await downloadToFile(fetch, `${baseUrl}/model.onnx`, destination, "Voice model", {
          attempts: 3,
          retryDelayMs: 5,
          preferCurl: true,
          sleepImpl: async (ms) => {
            delays.push(ms);
          },
        });

        expect(size).toBe(Buffer.byteLength("voice-model-bytes"));
        expect(await readFile(destination, "utf8")).toBe("voice-model-bytes");
        expect(okAttempts).toBe(2);
        expect(delays).toEqual([5]);

        const missingDelays: number[] = [];
        await expect(
          downloadToFile(fetch, `${baseUrl}/missing`, join(dir, "missing.onnx"), "Missing model", {
            attempts: 4,
            preferCurl: true,
            sleepImpl: async (ms) => {
              missingDelays.push(ms);
            },
          }),
        ).rejects.toThrow("Missing model download failed with HTTP 404.");
        expect(missingAttempts).toBe(1);
        expect(missingDelays).toEqual([]);
      },
    );
  });
});
