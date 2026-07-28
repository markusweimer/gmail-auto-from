// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import type { Rule } from "./rules";

/** Versioned envelope persisted in chrome.storage.sync under STORAGE_KEY. */
export interface StoredConfig {
  version: 1;
  rules: Rule[];
}

/** Storage key holding the StoredConfig envelope. */
export const STORAGE_KEY = "config";

/** The config used when nothing has been stored yet (no default rules). */
export function defaultConfig(): StoredConfig {
  return { version: 1, rules: [] };
}

/** Result of validating a single rule. */
export interface RuleValidation {
  /** Field-level error messages; empty object means the rule is valid. */
  errors: Partial<Record<"pattern" | "from", string>>;
  valid: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate a single rule's user-entered fields.
 * - pattern: non-empty, no whitespace, exactly one `@`.
 * - from: non-empty, basic `local@domain.tld` shape, no whitespace.
 */
export function validateRule(rule: Rule): RuleValidation {
  const errors: RuleValidation["errors"] = {};

  const pattern = rule.pattern ?? "";
  if (pattern.trim().length === 0) {
    errors.pattern = "Pattern is required.";
  } else if (/\s/.test(pattern)) {
    errors.pattern = "Pattern must not contain spaces.";
  } else if ((pattern.match(/@/g) ?? []).length !== 1) {
    errors.pattern = "Pattern must contain exactly one '@'.";
  }

  const from = rule.from ?? "";
  if (from.trim().length === 0) {
    errors.from = "From address is required.";
  } else if (!EMAIL_RE.test(from)) {
    errors.from = "Enter a valid email address.";
  }

  return { errors, valid: Object.keys(errors).length === 0 };
}

/** Returns true only if every rule in the list is valid. */
export function validateRules(rules: Rule[]): boolean {
  return rules.every((r) => validateRule(r).valid);
}

/** Normalize an unknown stored value into a StoredConfig. */
function coerceConfig(value: unknown): StoredConfig {
  if (
    value &&
    typeof value === "object" &&
    Array.isArray((value as StoredConfig).rules)
  ) {
    return { version: 1, rules: (value as StoredConfig).rules };
  }
  return defaultConfig();
}

/** Load the stored config from chrome.storage.sync, or the empty default. */
export function loadConfig(): Promise<StoredConfig> {
  return new Promise((resolve) => {
    chrome.storage.sync.get(STORAGE_KEY, (items) => {
      resolve(coerceConfig(items?.[STORAGE_KEY]));
    });
  });
}

/** Persist the config to chrome.storage.sync. */
export function saveConfig(config: StoredConfig): Promise<void> {
  return new Promise((resolve) => {
    chrome.storage.sync.set({ [STORAGE_KEY]: config }, () => resolve());
  });
}

/**
 * Subscribe to rule changes in chrome.storage.sync. The callback is invoked with
 * the new rule list whenever the stored config changes. Returns an unsubscribe
 * function.
 */
export function subscribeRules(cb: (rules: Rule[]) => void): () => void {
  const listener = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ) => {
    if (areaName !== "sync" || !(STORAGE_KEY in changes)) return;
    cb(coerceConfig(changes[STORAGE_KEY].newValue).rules);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
