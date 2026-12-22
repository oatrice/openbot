import { Deferred, Effect, Schema } from "effect";
import type { AutoUpdater } from "electron";

class SquirrelStageFailed extends Schema.TaggedError<SquirrelStageFailed>()("SquirrelStageFailed", {
  message: Schema.String,
}) {}

type StageSource = Pick<AutoUpdater, "once" | "removeListener" | "checkForUpdates">;

export const stageSquirrelUpdate = Effect.fn("stageSquirrelUpdate")(function* (
  source: StageSource,
  expectedVersion?: string,
  timeoutMs = 240_000,
) {
  const result = yield* Deferred.make<void, SquirrelStageFailed>();
  const notify = (message?: string) => {
    Deferred.doneUnsafe(
      result,
      message === undefined ? Effect.void : Effect.fail(new SquirrelStageFailed({ message })),
    );
  };
  const downloaded = (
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
        notify(`Squirrel staged a release that does not match ${expectedVersion}.`);
        return;
      }
    }
    notify();
  };
  const unavailable = () => notify("Squirrel found no update to stage.");
  const onError = (cause: Error) => notify(cause.message);
  const start = Effect.sync(() => {
    source.once("error", onError);
    source.once("update-not-available", unavailable);
    source.once("update-downloaded", downloaded);
    try {
      source.checkForUpdates();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause));
    }
  });
  const unsubscribe = Effect.sync(() => {
    source.removeListener("error", onError);
    source.removeListener("update-not-available", unavailable);
    source.removeListener("update-downloaded", downloaded);
  });
  yield* start.pipe(
    Effect.andThen(Deferred.await(result)),
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(new SquirrelStageFailed({ message: `Squirrel did not stage the update within ${timeoutMs} ms.` })),
    }),
    Effect.ensuring(unsubscribe),
  );
});
