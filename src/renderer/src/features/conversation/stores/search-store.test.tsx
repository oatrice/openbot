import { render, waitFor } from "@solidjs/testing-library";
import { createSignal, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import type { ChatSearchMatch } from "../chat-search";
import { createSearchStore } from "./search-store";

type Store = ReturnType<typeof createSearchStore>;

function Harness(props: { ready: (store: Store) => void }) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [matches, setMatches] = createSignal<ChatSearchMatch[]>([]);
  const [messageIds, setMessageIds] = createSignal<string[]>([]);
  const [activeIndex, setActiveIndex] = createSignal(-1);
  const [, setTotal] = createSignal(0);
  const store = createSearchStore({
    props: { messages: [] },
    chatSearchOpen: open,
    chatSearchQuery: query,
    activeChatSearchIndex: activeIndex,
    scrollElement: () => undefined,
    revealMatch: () => {},
    setChatSearchOpen: setOpen,
    setChatSearchQuery: setQuery,
    chatSearchMatches: matches,
    setChatSearchMatches: setMatches,
    chatSearchMessageIds: messageIds,
    setChatSearchMessageIds: setMessageIds,
    setChatSearchTotal: setTotal,
    setActiveChatSearchIndex: setActiveIndex,
  });
  props.ready(store);
  return (
    <>
      <textarea class="composer" />
      <Show when={open()}>
        <input class="chat-search-input" ref={store.setChatSearchInputElement} />
      </Show>
    </>
  );
}

function mount(): { store: Store; composer: HTMLTextAreaElement } {
  let store!: Store;
  render(() => <Harness ready={(value) => (store = value)} />);
  const composer = document.querySelector<HTMLTextAreaElement>(".composer");
  if (!composer) throw new Error("composer is missing");
  composer.focus();
  return { store, composer };
}

function searchInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(".chat-search-input");
  if (!input) throw new Error("search input is missing");
  return input;
}

describe("chat search focus", () => {
  it("focuses the search input before the shortcut handler returns", () => {
    const { store } = mount();

    store.openChatSearch();

    expect(searchInput()).toHaveFocus();
  });

  it("keeps focus in the search input when it is reopened before the return-focus frame", async () => {
    const { store } = mount();
    store.openChatSearch();

    store.closeChatSearch();
    store.openChatSearch();

    expect(searchInput()).toHaveFocus();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(searchInput()).toHaveFocus();
  });

  it("returns focus to the composer when search closes", async () => {
    const { store, composer } = mount();
    store.openChatSearch();

    store.closeChatSearch();

    await waitFor(() => expect(composer).toHaveFocus());
  });
});
