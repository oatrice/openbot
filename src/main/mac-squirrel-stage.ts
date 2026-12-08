import { Effect, Schema } from "effect";
import type { AutoUpdater } from "electron";

type SquirrelUpdater = Pick<AutoUpdater, "checkForUpdates" | "once" | "removeListener">;

class SquirrelStageFailed extends Schema.TaggedError<SquirrelStageFailed>()("SquirrelStageFailed", {
  message: Schema.String,
}) {}

const SQUIRREL_STAGE_TIMEOUT_MS = 240_000;

export function stageSquirrelUpdate(
  nativeUpdater: SquirrelUpdater,
  expectedVersion?: string,
  timeoutMs = SQUIRREL_STAGE_TIMEOUT_MS,
): Effect.Effect<void, SquirrelStageFailed> {
  return Effect.callback<void, SquirrelStageFailed>((resume) => {
    const removeListeners = () => {
      clearTimeout(deadline);
      nativeUpdater.removeListener("update-downloaded", staged);
      nativeUpdater.removeListener("update-not-available", notStaged);
      nativeUpdater.removeListener("error", failed);
    };
    const fail = (message: string) => {
      removeListeners();
      resume(Effect.fail(new SquirrelStageFailed({ message })));
    };
    const staged = (
      _event: unknown,
      _releaseNotes: string,
      releaseName: string,
      _releaseDate: Date,
      updateURL: string,
    ) => {
      if (expectedVersion !== undefined) {
        const candidate = `${releaseName ?? ""} ${updateURL ?? ""}`;
        const escaped = expectedVersion.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
        // Do not let 0.86.0-oat.1 match a staged 0.86.0-oat.10.
        if (!new RegExp(`${escaped}(?![0-9])`, "u").test(candidate)) {
          fail(`Squirrel staged a release that does not match ${expectedVersion}.`);
          return;
        }
      }
      removeListeners();
      resume(Effect.void);
    };
    const notStaged = () => fail("Squirrel found no update to stage.");
    const failed = (error: Error) => fail(error.message);
    const deadline = setTimeout(() => fail(`Squirrel did not stage the update within ${timeoutMs} ms.`), timeoutMs);
    nativeUpdater.once("update-downloaded", staged);
    nativeUpdater.once("update-not-available", notStaged);
    nativeUpdater.once("error", failed);
    try {
      nativeUpdater.checkForUpdates();
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    return Effect.sync(removeListeners);
  });
}
