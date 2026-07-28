// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import * as InboxSDK from "@inboxsdk/core";
import type ComposeView from "@inboxsdk/core/src/platform-implementation-js/views/compose-view";
import { type Rule } from "./rules";
import { selectRule } from "./matcher";
import { fromNoticeText } from "./notice";
import { loadConfig, subscribeRules } from "./storage";

/**
 * InboxSDK app id. Registered at https://www.inboxsdk.com/register.
 */
const APP_ID = "sdk_GMailReplyTo_6ca39ce6c3";

const LOG_PREFIX = "[gmail-auto-from]";

/** How long the "From set to ..." notice stays visible, in milliseconds. */
const NOTICE_TIMEOUT_MS = 4000;

/** Minimal structural type for the notice returned by addComposeNotice(). */
interface DismissableNotice {
  el: HTMLElement;
  destroy(): void;
  destroyed: boolean;
}

// Runs the moment the content script is injected, before InboxSDK loads.
// If you don't see this line in the Gmail console (with verbose logging on), the
// content script isn't being injected (check the manifest matches / that it loaded).
console.debug(`${LOG_PREFIX} content script injected on ${location.href}`);

/** Injects the stylesheet for the auto-From notice once per page. */
const injectStylesOnce = (() => {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const style = document.createElement("style");
    style.textContent = `
      .gaf-notice {
        display: flex;
        align-items: center;
        gap: 6px;
        background: #e8f0fe;
        color: #174ea6;
        border: 1px solid #aecbfa;
        border-radius: 6px;
        padding: 6px 10px;
        margin: 4px 0;
        font-size: 12px;
        line-height: 1.4;
        animation: gaf-notice-flash 0.9s ease-out;
      }
      .gaf-notice::before { content: "✓"; font-weight: 700; }
      @keyframes gaf-notice-flash {
        from { background: #fce8b2; }
        to { background: #e8f0fe; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };
})();

/** Per-compose state used to respect manual From overrides. */
interface ComposeState {
  /** True once the user has manually changed the From address. */
  userOverrode: boolean;
  /** The From value we most recently set programmatically (lowercased). */
  lastAutoSetFrom: string | null;
  /** The currently displayed notice, if any. */
  currentNotice: DismissableNotice | null;
  /** Handle for the pending notice auto-dismiss timer. */
  noticeTimer: number | null;
}

/** Current rule list, loaded from storage and kept up to date on changes. */
let rules: Rule[] = [];

/** Registry of compose windows currently open, so we can re-evaluate them live. */
const activeComposes = new Map<ComposeView, ComposeState>();

/** Re-run evaluation for every open compose that hasn't been manually overridden. */
function reevaluateAll(): void {
  for (const [composeView, state] of activeComposes) {
    if (!state.userOverrode) evaluate(composeView, state);
  }
}

/** Show a transient banner announcing an auto-selected From address. */
function showFromNotice(
  composeView: ComposeView,
  state: ComposeState,
  rule: Rule,
): void {
  injectStylesOnce();
  clearFromNotice(state);

  const notice = composeView.addComposeNotice() as DismissableNotice;
  notice.el.classList.add("gaf-notice");
  notice.el.textContent = fromNoticeText(rule);
  state.currentNotice = notice;

  state.noticeTimer = window.setTimeout(() => {
    if (!notice.destroyed) notice.destroy();
    if (state.currentNotice === notice) state.currentNotice = null;
    state.noticeTimer = null;
  }, NOTICE_TIMEOUT_MS);
}

/** Remove any pending timer and currently displayed notice. */
function clearFromNotice(state: ComposeState): void {
  if (state.noticeTimer !== null) {
    clearTimeout(state.noticeTimer);
    state.noticeTimer = null;
  }
  if (state.currentNotice && !state.currentNotice.destroyed) {
    state.currentNotice.destroy();
  }
  state.currentNotice = null;
}

/** Collect all recipient emails across To, Cc and Bcc. */
function allRecipients(composeView: ComposeView): string[] {
  return [
    ...composeView.getToRecipients(),
    ...composeView.getCcRecipients(),
    ...composeView.getBccRecipients(),
  ].map((c) => c.emailAddress);
}

/** Evaluate the rules for a compose window and set the From address if needed. */
function evaluate(composeView: ComposeView, state: ComposeState): void {
  if (state.userOverrode) return;

  const recipients = allRecipients(composeView);
  const rule = selectRule(recipients, rules);
  console.debug(
    `${LOG_PREFIX} evaluate: recipients=[${recipients.join(", ")}] ` +
      `matchedRule=${rule ? `${rule.pattern} -> ${rule.from}` : "none"}`,
  );
  if (!rule) return;

  const choices = composeView.getFromContactChoices().map((c) => c.emailAddress);
  const target = choices.find(
    (email) => email.toLowerCase() === rule.from.toLowerCase(),
  );
  if (!target) {
    console.warn(
      `${LOG_PREFIX} rule matched (${rule.pattern} -> ${rule.from}) but "${rule.from}" ` +
        `is not one of the available send-as addresses [${choices.join(", ")}]; ` +
        `leaving From unchanged.`,
    );
    return;
  }

  const current = composeView.getFromContact().emailAddress;
  if (current.toLowerCase() === target.toLowerCase()) {
    console.debug(`${LOG_PREFIX} From already set to ${target}; nothing to do.`);
    return;
  }

  state.lastAutoSetFrom = target.toLowerCase();
  composeView.setFromEmail(target);
  showFromNotice(composeView, state, rule);
  console.info(`${LOG_PREFIX} set From to ${target} (rule: ${rule.pattern})`);
}

function handleComposeView(composeView: ComposeView): void {
  const state: ComposeState = {
    userOverrode: false,
    lastAutoSetFrom: null,
    currentNotice: null,
    noticeTimer: null,
  };
  const reevaluate = () => evaluate(composeView, state);
  activeComposes.set(composeView, state);

  // Re-evaluate whenever recipients change. `recipientsChanged` is the primary
  // signal; the granular *ContactAdded events are listened to as well for
  // robustness, since the aggregate event can occasionally be missed.
  composeView.on("recipientsChanged", reevaluate);
  composeView.on("toContactAdded", reevaluate);
  composeView.on("ccContactAdded", reevaluate);
  composeView.on("bccContactAdded", reevaluate);

  // Detect manual From changes: any change to a value other than the one we set
  // ourselves is treated as a user override, after which we stop managing From.
  // We ignore events until we've auto-set at least once, because Gmail fires this
  // event with the default From when a compose window opens (not a user action).
  composeView.on("fromContactChanged", (data) => {
    const changedTo = data.contact.emailAddress.toLowerCase();
    if (state.lastAutoSetFrom === null) return; // initial/default From, not user-driven
    if (changedTo === state.lastAutoSetFrom) return; // our own change
    state.userOverrode = true;
    clearFromNotice(state); // the notice no longer reflects the current From
    console.debug(`${LOG_PREFIX} manual From change detected (${changedTo}); disabling auto-From.`);
  });

  // Clean up any pending notice/timer and deregister when the compose closes.
  composeView.on("destroy", () => {
    clearFromNotice(state);
    activeComposes.delete(composeView);
  });

  // Evaluate once for the initial recipient set (e.g. replies, mailto links).
  // Rules may still be loading; reevaluateAll() re-runs this once they arrive.
  evaluate(composeView, state);
}

console.debug(`${LOG_PREFIX} calling InboxSDK.load()...`);
InboxSDK.load(2, APP_ID)
  .then((sdk) => {
    sdk.Compose.registerComposeViewHandler(handleComposeView);
    console.info(`${LOG_PREFIX} initialized.`);
  })
  .catch((err) => {
    console.error(`${LOG_PREFIX} failed to load InboxSDK:`, err);
  });

// Load rules from storage, then keep them up to date. Any compose windows opened
// before this resolves are re-evaluated once the rules arrive, and again whenever
// the user saves changes on the Options page.
loadConfig()
  .then((config) => {
    rules = config.rules;
    console.debug(`${LOG_PREFIX} loaded ${rules.length} rule(s) from storage.`);
    reevaluateAll();
  })
  .catch((err) => {
    console.error(`${LOG_PREFIX} failed to load rules from storage:`, err);
  });

subscribeRules((newRules) => {
  rules = newRules;
  console.debug(`${LOG_PREFIX} rules updated (${rules.length}); re-evaluating open composes.`);
  reevaluateAll();
});
