# Fork feature evidence

Date: 2026-12-21. Captured 2026-12-18 to 2026-12-20 on the GCE VM (`openbot-vm`) during the v0.88
fork sync. This page records which fork feature changes have screenshot or video evidence, what each
capture proves, and what it does not prove. It documents the fork's local state, not upstream.

The files are kept outside the repository: the Library folder `OpenBot-v088-evidence` on the
owner's OpenBot, and `specs/openbot-v088-sync/evidence/` in the Board Advisor workspace. The latest
bundle is `openbot-v088-evidence-2026-12-20-r4.zip`; `DEMO-EVIDENCE.md` in the same folder describes
every set.

The captures ran on a development app with seeded sample data on Xvfb, not on a real desktop with a
GPU and not with a real account.

## Evidence by feature

| Feature | Evidence | Proves | Does not prove |
| --- | --- | --- | --- |
| Chat scroll buttons (`openbot:chat-scroll-navigation`) | 7 images in `scroll-endpoints-2026-12-20` | At the latest message only the up button shows, in the middle both show, at the top only the down button shows, and each button disappears exactly when its end is reached, in the main chat and in a side thread. No overlap with the sticky day or the thread tab bar. | One conversation, one viewport, four side threads. The side-thread down click is missing (the locator matched a hidden thread scroller), the main chat proves the action. The new-messages badge was not exercised. |
| Sticky day and thread tabs | 8 images and 3 reports in `sticky-tabs-2026-12-20` | With 4 thread tabs open, the sticky day (y 38-72) and the tab bar (y 3-37) do not overlap at widths 1200, 1000, 860, 720 and 620. | Widths are simulated through CDP. Only 4 tabs were tested. |
| Sticky day width in a side thread | 12 images, `sticky-fullwidth-clip.mp4` and a patch in `sticky-fullwidth-2026-12-20` | The side-thread sticky bar fills the scroller exactly like the main thread (bar 863 px on a scroller of 863 px, pill 183 px centered, offset 0) on threads 2, 3 and 4. | Captured in a worktree before the fix was merged. A still frame cannot prove stickiness; `StickyDayOverlay.dom.test.tsx` covers it. |
| Sticky day on other tabs | 7 full images and a comparison in `sticky-nonconversation-2026-12-20` | The sticky node stays in the DOM but is not painted on Workflows, Threads, Usage, Library or Settings (#202). | Paint result only; no interaction on those tabs. |
| Working agents indicator | `working.gif` (24 frames, 21 unique) and `working.mp4` in `working-agents-2026-12-20` | The three-dot animation runs (960 ms loop, next dot delayed 130 and 260 ms) and the row moves to the top with Working first. | Dots are 7 px, so a still image shows little. |
| Chat loading and retry (#191) | 4 images and `load-status-clip.mp4` (70 s) in `load-status-191-2026-12-20` | Loading state, error state with Retry, and a successful retry. | Captured with a local hook before it was merged. |
| Changed files card (#189) | 2 images and a report in `file-changes-189-2026-12-20` | The Changed files card and its opened state with synthetic data. | Synthetic data, not a real conversation. |
| Thai i18n (#187) and chat rendering (#182) | 9 images in `screenshots` | Settings and conversation in Thai, and the language switches back cleanly. Message bubbles, day markers, attachments, tables, mermaid and HTML previews render. | The mark-unread disabled tooltip state was not reproducible with seed data. |
| Mobile (#193) and browser extension (#194) | No capture | Nothing visual. | The VM has no Android emulator and no extension host; the evidence is the MR pipelines and tests. |

## Reading order

1. `DEMO-EVIDENCE.md` for the full description of every set.
2. The images and videos above, grouped by set.
3. For the sticky day, the DOM test in the repository, because a still frame cannot prove stickiness.
