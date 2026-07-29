// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { type Rule } from "./rules";
import { selectRule } from "./matcher";
import { fromNoticeText } from "./notice";
import { loadConfig, subscribeRules } from "./storage";
import type { ComposeNotice, ComposeSession, GmailAdapter } from "./gmail-adapter";
import { InboxSdkAdapter } from "./inboxsdk-adapter";

const LOG_PREFIX = "[gmail-auto-from]";

/** How long the "From set to ..." notice stays visible, in milliseconds. */
const NOTICE_TIMEOUT_MS = 4000;

/**
 * The Gmail integration used by this content script. Swapping this for a
 * different {@link GmailAdapter} implementation (e.g. a vanilla-DOM one) is all
 * that is required to support another browser; the logic below is adapter-agnostic.
 */
const adapter: GmailAdapter = new InboxSdkAdapter();

// Runs the moment the content script is injected, before the adapter loads.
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
  currentNotice: ComposeNotice | null;
  /** Handle for the pending notice auto-dismiss timer. */
  noticeTimer: number | null;
}

/** Current rule list, loaded from storage and kept up to date on changes. */
let rules: Rule[] = [];

/** Registry of compose windows currently open, so we can re-evaluate them live. */
const activeComposes = new Map<ComposeSession, ComposeState>();

/** Re-run evaluation for every open compose that hasn't been manually overridden. */
function reevaluateAll(): void {
  for (const [compose, state] of activeComposes) {
    if (!state.userOverrode) evaluate(compose, state);
  }
}

/** Show a transient banner announcing an auto-selected From address. */
function showFromNotice(
  compose: ComposeSession,
  state: ComposeState,
  rule: Rule,
): void {
  injectStylesOnce();
  clearFromNotice(state);

  const notice = compose.addNotice();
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

/** Evaluate the rules for a compose window and set the From address if needed. */
function evaluate(compose: ComposeSession, state: ComposeState): void {
  if (state.userOverrode) return;

  const recipients = compose.getRecipients();
  const rule = selectRule(recipients, rules);
  console.debug(
    `${LOG_PREFIX} evaluate: recipients=[${recipients.join(", ")}] ` +
      `matchedRule=${rule ? `${rule.pattern} -> ${rule.from}` : "none"}`,
  );
  if (!rule) return;

  const choices = compose.getFromChoices();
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

  const current = compose.getCurrentFrom();
  if (current.toLowerCase() === target.toLowerCase()) {
    console.debug(`${LOG_PREFIX} From already set to ${target}; nothing to do.`);
    return;
  }

  state.lastAutoSetFrom = target.toLowerCase();
  compose.setFrom(target);
  showFromNotice(compose, state, rule);
  console.info(`${LOG_PREFIX} set From to ${target} (rule: ${rule.pattern})`);
}

function handleCompose(compose: ComposeSession): void {
  const state: ComposeState = {
    userOverrode: false,
    lastAutoSetFrom: null,
    currentNotice: null,
    noticeTimer: null,
  };
  const reevaluate = () => evaluate(compose, state);
  activeComposes.set(compose, state);

  // Re-evaluate whenever recipients change.
  compose.onRecipientsChanged(reevaluate);

  // Detect manual From changes: any change to a value other than the one we set
  // ourselves is treated as a user override, after which we stop managing From.
  // We ignore events until we've auto-set at least once, because Gmail fires this
  // event with the default From when a compose window opens (not a user action).
  compose.onFromChanged((changedTo) => {
    if (state.lastAutoSetFrom === null) return; // initial/default From, not user-driven
    if (changedTo === state.lastAutoSetFrom) return; // our own change
    state.userOverrode = true;
    clearFromNotice(state); // the notice no longer reflects the current From
    console.debug(`${LOG_PREFIX} manual From change detected (${changedTo}); disabling auto-From.`);
  });

  // Clean up any pending notice/timer and deregister when the compose closes.
  compose.onDestroy(() => {
    clearFromNotice(state);
    activeComposes.delete(compose);
  });

  // Evaluate once for the initial recipient set (e.g. replies, mailto links).
  // Rules may still be loading; reevaluateAll() re-runs this once they arrive.
  evaluate(compose, state);
}

console.debug(`${LOG_PREFIX} loading Gmail adapter...`);
adapter.onCompose(handleCompose);
adapter
  .load()
  .then(() => {
    console.info(`${LOG_PREFIX} initialized.`);
  })
  .catch((err) => {
    console.error(`${LOG_PREFIX} failed to load Gmail adapter:`, err);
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
