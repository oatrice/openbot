# Working first — desktop device E2E and mobile checklist

Issue #15 checks that the `Working first` chat order (`#11`) works on a real app, not only in
Storybook and the unit tests.

| Layer | Where | Runs |
| --- | --- | --- |
| Pure function | `src/renderer/src/features/sidebar/sidebar-chat-order.test.ts` | `bunx vitest run --project node <file>` |
| Store integration | `src/renderer/src/features/sidebar/sidebar-working-first.integration.test.ts` | same, 6 tests |
| Storybook | `Navigation/Sidebar > WorkingFirst` | `bun run storybook` |
| Desktop device | `scripts/sidebar-working-first-e2e.ts` | `bun run test:sidebar-working-first` |
| Mobile | checklist below | manual, real phone |

## Desktop device check

The script drives the real sidebar in a dev app. It reads the order menu, changes the stored order,
pins an agent, and sends one long turn to a Codex agent that runs on a fake Codex binary.

| Check | Assertion |
| --- | --- |
| w1 | With no stored order, the menu shows `unread-group` |
| w2 | An unknown stored value (`oldest-first`) falls back to `unread-group` |
| w3 | A working agent moves to index 0 of its own section |
| w4 | When the reply ends, the agent returns to its layout index |
| w5 | A pinned agent stays in the pinned group while another agent works |
| w6 | The section order does not change while an agent works |
| w7 | `working-first` survives a reload |

Each failed check writes `.openbot-build/sidebar-working-first-e2e/<id>.png`; the run writes
`report.json` there. A check that needs a seed reports `blocked` with the seed step, and a failure
before the first check (no dev app, no fake Codex, no `--agent`) writes a report with one blocked
line. The exit code is 1 when a check fails or blocks, or the renderer reports an error.

The script restores the profile at the end of a run: it puts the stored chat order back (or removes
it when none was stored), unpins the agent it pinned, and puts the agent provider, model and effort
back.

### Seed

1. One dev app runs from this worktree: `bun run dev`.
2. The dev profile has at least two Codex agents in one section, one of them above the test agent.
3. A second section holds an agent to pin, so the pinned row cannot change the test section.
4. A Codex provider is signed in.

Prepare the fake Codex, then start the app with its environment:

```bash
bun run test:sidebar-working-first --prepare
bun run dev:stop
env OPENBOT_CODEX_PATH="<printed>" CODEX_HOME="<printed>" ... bun run dev
bun run test:sidebar-working-first --allow-mutations --agent="<codex agent name>"
```

The script changes the agent model to `gpt-5.5`, sends one prompt, pins one agent, and writes the
chat order. Run it on a seeded development profile only.

### Device and browser matrix

| Platform | How it runs | State |
| --- | --- | --- |
| macOS desktop (Electron) | seeded dev app + script | not run yet |
| Linux desktop (Electron, Xvfb) | seeded dev app + `xvfb-run` | blocked on the GCE host, 2026-12-06: see below |
| Windows desktop (Electron) | seeded dev app + script | not run yet |
| Web client (`apps/.../web`) | same store, no sidebar device script | provisional |
| iPhone | manual checklist | provisional, no phone on this host |
| Android | manual checklist | provisional, no phone on this host |

The store integration test and the unit test run on every operating system in CI and cover the order
rules. The device script covers the real renderer, menu and drag-free layout.

### Host attempt 2026-12-06 (GCE, Xvfb)

The dev app did not start on this host, so the 7 device checks did not run. The script kept its
pre-flight guard and wrote `.openbot-build/sidebar-working-first-e2e/report.json` with one blocked
line: `Start one dev app for this worktree with bun run dev.`

Two host errors blocked it:

1. The default Bun 1.4.5 is refused: `Unsupported Bun 1.4.5. OpenBot development requires stable Bun
   1.4.2.`
2. With Bun 1.4.2 installed under `/tmp/opencode/bun142`, the Auth API dev server failed before it
   became ready: `Cannot find package 'vite-module-runner:import-meta-resolve' imported from
   node_modules/.vite-temp/vite.config.ts...` and `The development Auth API stopped before it became
   ready.`

What is still needed for a pass: a host with the exact Bun 1.4.2 install whose dev stack starts, a
dev profile signed in to Codex, and at least two Codex agents in one section (one above the test
agent) plus a second section with an agent to pin.

## Mobile checklist

Record the phone model, OS version, app build and a screenshot or a short clip for each step.

1. Open **Agents**, then the sidebar.
2. Set **Sort chats → Working first**.
3. Send a long prompt to one agent; while its row shows the working mark, it is the first row of its
   group.
4. When the reply ends, the row returns to its earlier place.
5. Pin another agent; it stays at the top of **Pinned** while the first agent works.
6. Folders keep their order.
7. Force-quit and reopen the app: the order is still **Working first**.
8. Set the stored value to an unknown string (debug build), reopen: the order is **Unread group**.

A step that cannot be run has `provisional` next to it in the MR, with the reason.

### Owner gap (2026-12-06)

No phone is available on the GCE host and no device run has been recorded, so all 8 steps are
unverified. The owner must run them on a real iPhone and Android build, then attach a screenshot or a
short clip per step (or one clip that covers steps 3-7). Until then the mobile acceptance item stays
open; this document does not claim a mobile pass.

## Reset a profile after a failed run

The script cleans up on its own. After a hard stop, reset by hand:

1. Remove the `openbot:sidebar-chat-order` key in the dev profile storage, or set **Sort chats**
   back to **Unread group**.
2. Unpin the agent the run pinned.
3. Set the agent provider, model and reasoning effort back in Agent settings.
4. Reload the window.

The fake Codex files stay in `.openbot-build/sidebar-working-first-e2e/fake-codex/`, which git
ignores.

## Flaky-test policy

1. The script retries nothing. A failed check fails the run and keeps its screenshot and report.
2. A check that fails once and passes on a clean rerun with the same commit and seed is **flaky**.
   Write it in the issue with the two report paths; do not hide it with a retry.
3. Fix or quarantine a flaky check within the same sprint. A quarantined check stays in the report
   as `blocked` with the reason, never as `passed`.
4. UI waits use a state condition (`waitForFunction`, `waitFor`), not a fixed sleep. The one poll is
   the fake-Codex log check, with a bounded deadline. The default timeout is 180 s; a turn gets four
   times that.
5. A missing display, provider or seed reports `blocked` with the exact seed step, not `failed`.
