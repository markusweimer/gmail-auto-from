# Gmail Auto From-Address

A Chrome extension that automatically selects the correct Gmail **From** address
based on who you're emailing. For example, when any recipient matches
`*@apache.org`, the From address is set to `weimer@apache.org`.

See [`docs/spec.md`](docs/spec.md) for the full design and decisions.

## How it works

- Uses [InboxSDK](https://www.inboxsdk.com/) to hook into Gmail compose windows,
  accessed through a small `GmailAdapter` abstraction so the core logic stays
  independent of InboxSDK (see [`docs/spec.md`](docs/spec.md)).
- Watches the **To / Cc / Bcc** recipients live.
- When any recipient matches a rule, sets the compose window's From address.
- Shows a brief banner in the compose window confirming the change (auto-dismisses
  after a few seconds).
- **Highest-priority rule wins** — rules are an ordered list (top = highest priority).
- **Never overrides a manual change**: if you change the From address yourself, the
  extension stops managing From for that compose window.
- If a rule's target isn't one of your Gmail *send-as* addresses, it is skipped
  silently (a warning is logged to the console).
- Rules are user-editable on the **Options page** and stored in `chrome.storage.sync`;
  saved changes apply live to open Gmail tabs.

## Configuring rules

Rules are managed through the extension's **Options page** and stored in
`chrome.storage.sync` (so they follow you across Chrome profiles). There are no rules
by default — a fresh install does nothing until you add one.

Open the Options page via `chrome://extensions` → find *Gmail Auto From-Address* →
**Details** → **Extension options**.

Each rule has:

- **Recipient pattern** — a glob matched against each recipient email. `*` matches any
  sequence of characters, `?` matches a single character. Matching is case-insensitive
  and anchored to the whole address (e.g. `*@example.com`).
- **From address** — the send-as address to switch to. It must exactly match one of
  your configured Gmail *send-as* addresses (Gmail Settings → Accounts → "Send mail
  as"). Entered as free text, since the Options page can't read your Gmail aliases.
- **Subdomains** — when checked, a domain pattern also matches any subdomain. For
  example `*@apache.org` then matches both `id@apache.org` and `id@ci.apache.org`,
  while still not matching look-alike domains like `id@notapache.org`.

Rules are checked top to bottom — the **first** rule whose pattern matches any
recipient wins. Use the ▲/▼ buttons to set priority. Invalid rows disable **Save**.
Saved changes apply immediately to already-open Gmail tabs.

## Prerequisites

- Node.js and npm.
- A Gmail account with one or more additional *send-as* addresses configured.

## Build

```bash
npm install
npm run build      # bundles to dist/
npm run watch      # rebuild on change
npm run typecheck  # tsc --noEmit
npm test           # unit tests (vitest)
```

The build produces a loadable extension in `dist/` containing `manifest.json`,
`content.js`, the Options page (`options.html` / `options.css` / `options.js`), and
InboxSDK's `pageWorld.js` and `background.js`.

> **InboxSDK MV3 note:** the extension registers `@inboxsdk/core`'s `background.js`
> as its service worker and requests the `scripting` permission. This is required so
> InboxSDK can inject `pageWorld.js` into Gmail's page context; without it,
> `InboxSDK.load()` never resolves.

## Load into Chrome

1. `npm run build`
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/` directory.
5. Open the extension's **Details → Extension options** and add at least one rule.
6. Open/refresh Gmail.

> **InboxSDK app id:** `src/content.ts` uses a development `APP_ID`. Register a free
> app id at <https://www.inboxsdk.com/register> and replace it before publishing.

## Manual test checklist

With multiple send-as addresses configured:

- Add a recipient matching a rule → From switches to the rule's address, and a
  confirmation banner appears briefly in the compose window.
- Manually change From → editing recipients afterwards does **not** override it.
- Use a rule whose `from` is **not** a valid send-as address → From is unchanged and
  a warning appears in the DevTools console.
- Add recipients matching two different rules → the higher-priority (earlier) rule wins.
- On the Options page: add/edit/delete and reorder rules, toggle **Subdomains**;
  invalid rows disable **Save**; after saving, an already-open Gmail compose updates live.

## Roadmap

- Import/export of rules.
- A "From" dropdown populated from your Gmail send-as addresses.
- Optionally revert the From address when the triggering recipient is removed.

## License

Licensed under the [Apache License, Version 2.0](LICENSE). Unless required by
applicable law or agreed to in writing, this software is distributed on an
"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.

See the [NOTICE](NOTICE) file for attribution of third-party software bundled in
the built extension (InboxSDK, MIT OR Apache-2.0).
