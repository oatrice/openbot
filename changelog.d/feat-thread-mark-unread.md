### Added

- A thread tab menu has Mark as unread. The tab shows the unread dot, and opening the thread clears it again. The action uses the existing read cursor, so the tab badge and the conversation boundary agree. A server that does not support the action hides it instead of failing.
- Mark as unread reads a thread it has not opened yet before it acts. A thread with only user messages stays read, and the app says there is nothing to mark instead of showing a dot that disappears.
