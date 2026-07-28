// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import type { Rule } from "./rules";

/** Human-readable message shown when the From address is auto-set by a rule. */
export function fromNoticeText(rule: Rule): string {
  return `From set to ${rule.from} (matched rule: ${rule.pattern})`;
}
