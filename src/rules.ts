// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
/**
 * A single mapping from a recipient pattern to the desired "From" address.
 */
export interface Rule {
  /** Glob-like pattern matched against a recipient email, e.g. "*@apache.org". */
  pattern: string;
  /** Send-as address to select when the pattern matches, e.g. "weimer@apache.org". */
  from: string;
  /**
   * When true, a domain pattern also matches any subdomain of that domain.
   * For example `*@apache.org` with `matchSubdomains: true` also matches
   * `id@subdomain.apache.org` and `id@a.b.apache.org`.
   */
  matchSubdomains?: boolean;
}

