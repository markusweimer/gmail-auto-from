// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { describe, it, expect } from "vitest";
import {
  globToRegExp,
  patternMatchesAny,
  expandRulePatterns,
  ruleMatches,
  selectRule,
} from "../src/matcher";
import type { Rule } from "../src/rules";

describe("globToRegExp", () => {
  it("matches a full-domain wildcard", () => {
    const re = globToRegExp("*@apache.org");
    expect(re.test("weimer@apache.org")).toBe(true);
    expect(re.test("a.b@apache.org")).toBe(true);
    expect(re.test("weimer@apache.org.evil.com")).toBe(false);
    expect(re.test("weimer@notapache.org")).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(globToRegExp("*@Apache.org").test("WEIMER@apache.ORG")).toBe(true);
  });

  it("supports single-character wildcard", () => {
    const re = globToRegExp("user?@example.com");
    expect(re.test("user1@example.com")).toBe(true);
    expect(re.test("user@example.com")).toBe(false);
    expect(re.test("user12@example.com")).toBe(false);
  });

  it("escapes regex metacharacters and anchors fully", () => {
    const re = globToRegExp("a.b+c@x.com");
    expect(re.test("a.b+c@x.com")).toBe(true);
    expect(re.test("aXbPc@xXcom")).toBe(false);
    expect(re.test("prefixa.b+c@x.com")).toBe(false);
  });
});

describe("patternMatchesAny", () => {
  it("returns true when any recipient matches", () => {
    expect(
      patternMatchesAny("*@apache.org", ["x@gmail.com", "y@apache.org"]),
    ).toBe(true);
  });
  it("returns false when none match", () => {
    expect(patternMatchesAny("*@apache.org", ["x@gmail.com"])).toBe(false);
  });
});

describe("subdomain matching", () => {
  const base: Rule = { pattern: "*@apache.org", from: "weimer@apache.org" };
  const sub: Rule = { ...base, matchSubdomains: true };

  it("without matchSubdomains, only the exact domain matches", () => {
    expect(ruleMatches(base, ["id@apache.org"])).toBe(true);
    expect(ruleMatches(base, ["id@subdomain.apache.org"])).toBe(false);
  });

  it("with matchSubdomains, both base domain and subdomains match", () => {
    expect(ruleMatches(sub, ["id@apache.org"])).toBe(true);
    expect(ruleMatches(sub, ["id@subdomain.apache.org"])).toBe(true);
    expect(ruleMatches(sub, ["id@a.b.apache.org"])).toBe(true);
  });

  it("with matchSubdomains, unrelated look-alike domains do NOT match", () => {
    expect(ruleMatches(sub, ["id@notapache.org"])).toBe(false);
    expect(ruleMatches(sub, ["id@apache.org.evil.com"])).toBe(false);
  });

  it("expandRulePatterns adds a subdomain variant only when enabled", () => {
    expect(expandRulePatterns(base)).toEqual(["*@apache.org"]);
    expect(expandRulePatterns(sub)).toEqual(["*@apache.org", "*@*.apache.org"]);
  });

  it("selectRule picks a subdomain-enabled rule for a subdomain recipient", () => {
    const rules: Rule[] = [sub];
    expect(selectRule(["dev@ci.apache.org"], rules)?.from).toBe("weimer@apache.org");
  });
});

describe("selectRule", () => {
  const rules: Rule[] = [
    { pattern: "*@infra.apache.org", from: "infra@apache.org" },
    { pattern: "*@apache.org", from: "weimer@apache.org" },
    { pattern: "*@example.com", from: "me@example.com" },
  ];

  it("returns null when no recipients", () => {
    expect(selectRule([], rules)).toBeNull();
    expect(selectRule(["   "], rules)).toBeNull();
  });

  it("returns null when no rule matches", () => {
    expect(selectRule(["x@gmail.com"], rules)).toBeNull();
  });

  it("returns the highest-priority rule when multiple match", () => {
    const picked = selectRule(
      ["someone@example.com", "dev@infra.apache.org"],
      rules,
    );
    expect(picked?.from).toBe("infra@apache.org");
  });

  it("respects array order for priority regardless of recipient order", () => {
    const picked = selectRule(
      ["dev@infra.apache.org", "someone@apache.org"],
      rules,
    );
    expect(picked?.from).toBe("infra@apache.org");
  });

  it("matches across whitespace and mixed case", () => {
    const picked = selectRule(["  Y@Apache.ORG "], rules);
    expect(picked?.from).toBe("weimer@apache.org");
  });
});
