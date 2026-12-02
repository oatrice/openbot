import { Toaster, toast } from "@openbot/ui";
import { render, screen } from "@solidjs/testing-library";
import type { JSX } from "@solidjs/web";
import { afterEach, expect, it } from "vitest";

// A plain control, independent of the provider-update feature: these cases prove the
// shared Toaster contract, not the feature threshold.
function fakeStackAction(): JSX.Element {
  return (
    <li class="ui-toast-stack-action">
      <button type="button">Close all</button>
    </li>
  );
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
}

afterEach(async () => {
  toast.dismiss();
  // sonner removes a dismissed toast through window.setTimeout, which fake timers do not patch.
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  await flush();
});

it("D-14: a Toaster without stackAction shows only the toast", async () => {
  render(() => <Toaster />);
  toast("Note");
  await flush();

  expect(screen.queryByRole("button", { name: "Close all" })).toBeNull();
  expect(document.querySelectorAll("li[data-sonner-toast]")).toHaveLength(1);
});

it("D-13: stackAction without a sonner list renders nothing", async () => {
  render(() => <Toaster stackAction={fakeStackAction} />);
  await flush();

  expect(screen.queryByRole("button", { name: "Close all" })).toBeNull();
  expect(document.querySelector("ol[data-sonner-toaster]")).toBeNull();
});

it("D-16: stackAction renders exactly one control inside the sonner list", async () => {
  render(() => <Toaster stackAction={fakeStackAction} />);
  toast("One");
  toast("Two");
  await flush();

  const buttons = screen.queryAllByRole("button", { name: "Close all" });
  expect(buttons).toHaveLength(1);
  expect(buttons[0]?.closest("ol[data-sonner-toaster]")).not.toBeNull();
});
