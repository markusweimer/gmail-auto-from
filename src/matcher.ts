// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import type { Rule } from "./rules";

/**
 * Compile a glob-like pattern into a case-insensitive, fully-anchored RegExp.
 *
 * Supported wildcards:
 *   `*` — matches any sequence of characters (including none)
 *   `?` — matches exactly one character
 *
 * All other characters are treated literally (regex metacharacters are escaped).
 */
export function globToRegExp(pattern: string): RegExp {
  let out = "^";
  for (const ch of pattern) {
    if (ch === "*") {
      out += ".*";
    } else if (ch === "?") {
      out += ".";
    } else {
      out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  out += "$";
  return new RegExp(out, "i");
}

/** Returns true if any recipient matches the given glob pattern. */
export function patternMatchesAny(pattern: string, recipients: string[]): boolean {
  const re = globToRegExp(pattern);
  return recipients.some((r) => re.test(r.trim()));
}

/**
 * Expand a rule into the concrete glob patterns to test against recipients.
 *
 * The rule's own `pattern` is always included. When `matchSubdomains` is true and
 * the pattern has a domain part (contains `@`), an extra pattern is added with
 * `*.` inserted right after the `@`. For example `*@apache.org` also yields
 * `*@*.apache.org`, so the rule matches both `id@apache.org` (base pattern) and
 * `id@subdomain.apache.org` (subdomain pattern), while still NOT matching
 * unrelated domains such as `id@notapache.org`.
 */
export function expandRulePatterns(rule: Rule): string[] {
  const patterns = [rule.pattern];
  if (rule.matchSubdomains) {
    const at = rule.pattern.indexOf("@");
    if (at >= 0) {
      patterns.push(`${rule.pattern.slice(0, at + 1)}*.${rule.pattern.slice(at + 1)}`);
    }
  }
  return patterns;
}

/** Returns true if the rule matches any of the (already normalized) recipients. */
export function ruleMatches(rule: Rule, recipients: string[]): boolean {
  return expandRulePatterns(rule).some((p) => patternMatchesAny(p, recipients));
}

/**
 * Select the highest-priority rule whose pattern matches any recipient.
 * Rules are evaluated in array order (index 0 = highest priority).
 * Returns null when no rule matches.
 */
export function selectRule(recipients: string[], rules: Rule[]): Rule | null {
  const cleaned = recipients
    .map((r) => r.trim().toLowerCase())
    .filter((r) => r.length > 0);
  if (cleaned.length === 0) return null;
  for (const rule of rules) {
    if (ruleMatches(rule, cleaned)) return rule;
  }
  return null;
}
