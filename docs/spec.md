# Gmail Auto From-Address Chrome Extension — Specification

## Problem

When composing an email in Gmail, the correct sender ("From") address often depends
on who the email is going to. Manually switching the From address for every message is
error-prone. This extension automatically selects a specific From address when a
recipient matches a configured pattern.

**Example:** When any recipient matches `*@apache.org`, set From to `weimer@apache.org`.

## Approach

A Manifest V3 Chrome extension that uses the [InboxSDK](https://www.inboxsdk.com/)
library to hook into Gmail's compose windows. For each open compose view, the extension
watches the recipient list (To/Cc/Bcc) and, when a recipient matches a configured rule,
sets the compose window's From address to the rule's target — unless the user has
manually changed the From address in that compose window.

All Gmail interaction is isolated behind a small `GmailAdapter` interface (see
[Gmail adapter abstraction](#gmail-adapter-abstraction)); InboxSDK is one
implementation of it. The rule matching, storage, and notice logic are
platform-agnostic and do not depend on InboxSDK directly.

## Confirmed Decisions

| Topic | Decision |
|-------|----------|
| Rule configuration | **Options page** UI backed by `chrome.storage.sync`. (Rules were originally hardcoded in `rules.ts`; that seed is removed — see "Configuration UI".) |
| Gmail integration | **InboxSDK** (robust against Gmail DOM changes), accessed through a `GmailAdapter` abstraction so alternative implementations (e.g. vanilla DOM) can be added without touching the core logic. |
| Trigger recipients | **Any** recipient in To, Cc, or Bcc matching a pattern. |
| Subdomain matching | Per-rule opt-in via `matchSubdomains`. When enabled, a domain pattern also matches any subdomain (e.g. `id@subdomain.apache.org`). |
| Dynamism | **Live** — re-evaluate whenever recipients change; **never override** a manual From change by the user. |
| Multiple matches | **Highest-priority rule wins** — rules are an ordered list; the first (top) rule whose pattern matches any recipient is applied. |
| Target not a valid send-as address | **Skip silently** — leave From unchanged, log a warning to the console. |

## Rule Model

```
Rule {
  pattern:          string    // glob-like, e.g. "*@apache.org"; matched against each recipient email
  from:             string    // target send-as address, e.g. "weimer@apache.org"
  matchSubdomains?: boolean   // when true, also match any subdomain of the pattern's domain
}
```

- Rules are an **ordered array**; index 0 is highest priority.
- Pattern matching: a simple glob supporting `*` (any chars) and `?` (single char),
  case-insensitive, anchored to the full email address. Internally compiled to a RegExp.
- **Subdomain matching:** when `matchSubdomains` is true and the pattern has a domain
  part (contains `@`), the rule additionally matches the pattern with `*.` inserted
  right after the `@`. For example `*@apache.org` also matches
  `id@subdomain.apache.org` and `id@a.b.apache.org`, while still **not** matching
  look-alike domains such as `id@notapache.org` or `id@apache.org.evil.com`. The base
  domain remains matched by the original pattern.
- A rule matches a compose window if **any** recipient (To ∪ Cc ∪ Bcc) matches it.
- The applied rule is the **first** matching rule in array order.

## Behavior

1. On Gmail load, initialize InboxSDK and register a compose view handler.
2. For each compose view:
   - Track a per-compose flag `userOverrode` (default `false`).
   - Track `lastAutoSetFrom` (the value we last programmatically set).
   - Listen for `recipientsChanged` and also evaluate once on compose open.
   - Listen for `fromContactChanged` to detect a **manual** From change:
     if the new From differs from `lastAutoSetFrom`, set `userOverrode = true`
     and stop auto-managing From for this compose window.
   - Evaluation logic:
     1. If `userOverrode`, do nothing.
     2. Collect all recipient emails from To/Cc/Bcc.
     3. Find the first rule (by array order) whose pattern matches any recipient.
     4. If a rule matches:
        - Confirm `rule.from` is present in `getFromContactChoices()`.
          - If **not** available, log a warning and leave From unchanged.
          - If available and current From != `rule.from`, call `setFromEmail(rule.from)`,
            record `lastAutoSetFrom = rule.from`, and show a visual notice (below).
     5. If no rule matches, leave From unchanged (do not revert previous auto-set).

### Visual indication

When the From address is auto-set, a transient banner is shown in the compose window
via InboxSDK's `composeView.addComposeNotice()`:
- The banner reads e.g. *"✓ From set to weimer@apache.org (matched rule: \*@apache.org)"*.
- It briefly flashes (CSS keyframe) to draw the eye, then auto-dismisses after
  `NOTICE_TIMEOUT_MS` (4s).
- Only one banner exists per compose window at a time: showing a new one first
  destroys the previous notice and clears its timer.
- The banner is cleared immediately if the user manually overrides the From address,
  and when the compose window is destroyed.
- Styling is injected once per page as a `.gaf-notice` stylesheet. The message text is
  produced by the pure, unit-tested `fromNoticeText(rule)` helper.

### Manual-override detection detail

InboxSDK fires `fromContactChanged` for both programmatic and user changes, and also
once with the **default From** when a compose window first opens. To distinguish a
genuine manual override:
- We set `lastAutoSetFrom` immediately **before** calling `setFromEmail`.
- While `lastAutoSetFrom` is `null` (we have not auto-set anything yet), all
  `fromContactChanged` events are ignored — the initial/default From is not a user
  action and must not disable auto-From.
- If a `fromContactChanged` event reports a value equal to `lastAutoSetFrom`, it is our
  own change → ignore.
- Otherwise (a different value after we have auto-set), it was the user → set
  `userOverrode = true` and stop managing From for this compose window.

## Configuration UI (Options page)

Rules are managed by the user through the extension's **Options page**
(`chrome://extensions` → the extension → *Details* → *Extension options*, also
openable via `chrome.runtime.openOptionsPage()`), and persisted in
`chrome.storage.sync`.

### Storage model

- Single storage key `config` holding a versioned envelope:

  ```
  StoredConfig {
    version: 1
    rules:   Rule[]     // ordered; index 0 = highest priority
  }
  ```

- `Rule` is unchanged: `{ pattern: string; from: string; matchSubdomains?: boolean }`.
- Stored in `chrome.storage.sync` (syncs across the user's Chrome profiles).
- **No default seed.** On a fresh install the rule list is **empty**; the previously
  hardcoded `*@apache.org` rule is removed from the source. With no rules, the content
  script simply never changes the From address.
- Access is centralized in a small `src/storage.ts` module used by both the content
  script and the options page:
  - `loadConfig(): Promise<StoredConfig>` — returns the stored config, or
    `{ version: 1, rules: [] }` when nothing is stored.
  - `saveConfig(config): Promise<void>` — writes the envelope.
  - `subscribeRules(cb): () => void` — wraps `chrome.storage.onChanged` (area `sync`)
    and invokes `cb(rules)` whenever `config` changes; returns an unsubscribe function.
  - `validateRule` / `validateRules` — pure validators (see below), shared with the UI.

### Options page UI

Plain HTML + TypeScript (bundled by esbuild to `dist/options.js`; `options.html` and
its stylesheet copied from `public/`). No UI framework, to keep dependencies minimal.

Layout: an ordered **table of rules**, one row each, plus an **Add rule** button and a
**Save** button. Each row provides:

- **Priority / order controls** — “▲” and “▼” buttons to move the rule up/down. Row
  order is the rule priority (top = highest). (Up/down buttons rather than drag-and-drop
  to avoid extra dependencies.)
- **Pattern** — free-text input (glob, e.g. `*@apache.org`).
- **From** — free-text email input. (The Options page runs outside Gmail and therefore
  cannot enumerate the user's Gmail *send-as* addresses; a helper note reminds the user
  the value must exactly match one of their Gmail “Send mail as” aliases. A mismatch is
  still handled gracefully at runtime by the existing silent-skip behavior.)
- **Match subdomains** — a checkbox mapping to `matchSubdomains`.
- **Delete** — removes the row.

Behavioral details:

- **Empty state:** when there are no rules, show an explanatory message and the
  **Add rule** button only.
- **Live validation:** each row is validated as the user types. Invalid rows are marked
  with an inline message; **Save is disabled** while any row is invalid. Validation rules:
  - `pattern`: non-empty, contains no whitespace, and contains exactly one `@`.
  - `from`: non-empty and matches a basic email shape (`local@domain.tld`, no whitespace).
  - `matchSubdomains`: boolean (from the checkbox).
- **Save:** writes the current (validated, ordered) rules via `saveConfig`. A brief
  “Saved” confirmation is shown. The in-memory editing model is the source of truth
  while editing; Save persists it.
- **Load:** on open, populate the table from `loadConfig()`.
- The page does not auto-save on each keystroke; changes are committed on **Save**.

### Live application to open Gmail tabs

The content script no longer imports a static `RULES` constant. Instead:

1. On startup it `await`s `loadConfig()` and keeps the rules in a module-level
   mutable `let rules: Rule[]`.
2. It maintains a registry of **active compose states** (each `ComposeView` handled,
   with its `ComposeState`). Compose entries are removed on the compose `destroy` event.
3. It calls `subscribeRules((newRules) => { rules = newRules; reevaluateAll(); })`.
   `reevaluateAll()` re-runs `evaluate` for every active compose that has **not** been
   manually overridden (`userOverrode === false`), so saved changes take effect
   immediately in already-open compose windows as well as new ones.
4. Because rules load asynchronously, the initial `evaluate` for a compose must run
   after (or be re-run once) the first `loadConfig()` resolves.

Note: `selectRule(recipients, rules)` already takes the rule list as a parameter, so the
matching core (`matcher.ts`) needs no changes — only the source of the rules changes.

## Project Structure

```
.
├── docs/
│   └── spec.md                 # this document
├── src/
│   ├── content.ts              # entry: wires the adapter to eval logic + notice
│   ├── gmail-adapter.ts        # GmailAdapter / ComposeSession interfaces (browser-agnostic)
│   ├── inboxsdk-adapter.ts     # GmailAdapter implementation backed by InboxSDK
│   ├── matcher.ts              # glob compilation + recipient matching helpers
│   ├── notice.ts               # pure text helper for the auto-From banner
│   ├── rules.ts                # Rule type (rule list now lives in storage, not code)
│   ├── storage.ts              # chrome.storage.sync load/save/subscribe + validators
│   └── options.ts              # Options page controller (table UI, validation, save)
├── public/
│   ├── manifest.json           # MV3 manifest (adds "storage" permission + options_page)
│   ├── options.html            # Options page markup
│   └── options.css             # Options page styles
├── package.json
├── tsconfig.json
└── (build tooling: esbuild bundling content.ts + options.ts to dist/)
```

## Gmail adapter abstraction

All Gmail-specific behavior lives behind a `GmailAdapter` interface
(`src/gmail-adapter.ts`), which exposes:

- `load()` — initialize the integration.
- `onCompose(handler)` — invoke `handler` for each compose window that opens,
  passing a `ComposeSession`.

A `ComposeSession` provides the operations the core logic needs, in terms of
plain email strings and callbacks (no InboxSDK types leak out):

- reads: `getRecipients()`, `getFromChoices()`, `getCurrentFrom()`
- actions: `setFrom(email)`, `addNotice()`
- events: `onRecipientsChanged(cb)`, `onFromChanged(cb)`, `onDestroy(cb)`

`src/content.ts` depends only on these interfaces. The default implementation is
`InboxSdkAdapter` (`src/inboxsdk-adapter.ts`), which wraps InboxSDK's
`ComposeView`. Supporting another browser — or dropping the InboxSDK/App-ID
runtime dependency — is a matter of providing an alternative `GmailAdapter`
(e.g. a vanilla-DOM implementation) and selecting it in `content.ts`; no changes
to the matching, storage, or notice logic are required.

## Manifest V3 / InboxSDK Notes

- InboxSDK under MV3 injects its `pageWorld.js` into the page's MAIN world. It does
  this by sending an `inboxsdk__injectPageWorld` message to the extension's
  **background service worker**, which must call `chrome.scripting.executeScript`
  (`world: "MAIN"`, `files: ["pageWorld.js"]`). The package ships a ready-made
  handler at `@inboxsdk/core/background.js` — it must be registered as the
  `background.service_worker` and the manifest must include the `scripting`
  permission. **Without this background worker, `InboxSDK.load()` hangs forever**
  (content script logs "calling load" but never "initialized").
- `pageWorld.js` must also be declared as a `web_accessible_resource`.
- `content_scripts` matches: `https://mail.google.com/*`.
- Register the extension app id from InboxSDK (free registration) or use the sandbox
  app id during development.
- Bundle TypeScript → content script and options page via esbuild into `dist/`.
  The build also copies `pageWorld.js` and `background.js` from `@inboxsdk/core`,
  plus `options.html` / `options.css` from `public/`.
- The manifest additionally declares the `"storage"` permission and an
  `"options_page": "options.html"` (or `options_ui`) entry for the configuration UI.

## Testing Strategy

- **Unit tests** (Vitest/Jest) for the pure logic — no browser required:
  - glob → RegExp compilation (`*`, `?`, escaping, case-insensitivity, anchoring).
  - `matchSubdomains` expansion: base + subdomain patterns; look-alike domains excluded.
  - `selectRule(recipients, rules)` returns the highest-priority match, `null` when none.
  - recipient collection dedupes across To/Cc/Bcc.
  - `validateRule` / `validateRules`: accepts valid rows; rejects empty/whitespace
    patterns, patterns without exactly one `@`, and malformed `from` emails.
- **Storage module** tests with a mocked `chrome.storage.sync`:
  - `loadConfig` returns the empty default when nothing is stored, and round-trips a
    saved config.
  - `subscribeRules` fires with the new rules on a `sync`-area `config` change and the
    returned function unsubscribes.
- **Manual/E2E** in a real Gmail account with multiple send-as addresses:
  - Add matching recipient → From switches.
  - Manually change From → subsequent recipient edits do not override it.
  - Target not in send-as list → From unchanged + console warning.
  - Multiple matching recipients of different rules → top rule wins.
  - Options page: add/edit/delete/reorder rules and toggle subdomains; invalid rows
    disable Save; saving updates an already-open Gmail compose live.

## Out of Scope (for now)

- Per-rule enable/disable toggle (delete to remove for now).
- Drag-and-drop reordering (up/down buttons are used instead).
- JSON import/export of rules.
- A `from` dropdown populated from the user's Gmail send-as addresses (free-text only).
- Per-account (multi-login) scoping beyond what Gmail/InboxSDK expose.
- Reverting an auto-set From when the triggering recipient is removed.

## Open Follow-ups (future)

- Optionally revert From when no rule matches after previously auto-setting.
- JSON import/export and/or a send-as-populated `from` dropdown.
