// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { describe, it, expect } from "vitest";
import { validateRule, validateRules } from "../src/storage";
import type { Rule } from "../src/rules";

const ok: Rule = { pattern: "*@apache.org", from: "weimer@apache.org" };

describe("validateRule", () => {
  it("accepts a well-formed rule", () => {
    const { valid, errors } = validateRule(ok);
    expect(valid).toBe(true);
    expect(errors).toEqual({});
  });

  it("accepts a rule with matchSubdomains set", () => {
    expect(validateRule({ ...ok, matchSubdomains: true }).valid).toBe(true);
  });

  it("rejects an empty pattern", () => {
    expect(validateRule({ ...ok, pattern: "" }).errors.pattern).toBeTruthy();
    expect(validateRule({ ...ok, pattern: "   " }).errors.pattern).toBeTruthy();
  });

  it("rejects a pattern with whitespace", () => {
    expect(validateRule({ ...ok, pattern: "* @apache.org" }).errors.pattern).toBeTruthy();
  });

  it("rejects a pattern without exactly one '@'", () => {
    expect(validateRule({ ...ok, pattern: "*apache.org" }).errors.pattern).toBeTruthy();
    expect(validateRule({ ...ok, pattern: "*@a@b.org" }).errors.pattern).toBeTruthy();
  });

  it("rejects an empty or malformed from address", () => {
    expect(validateRule({ ...ok, from: "" }).errors.from).toBeTruthy();
    expect(validateRule({ ...ok, from: "not-an-email" }).errors.from).toBeTruthy();
    expect(validateRule({ ...ok, from: "a@b" }).errors.from).toBeTruthy();
    expect(validateRule({ ...ok, from: "a b@x.com" }).errors.from).toBeTruthy();
  });
});

describe("validateRules", () => {
  it("is true only when every rule is valid", () => {
    expect(validateRules([])).toBe(true);
    expect(validateRules([ok, { ...ok, from: "x@y.com" }])).toBe(true);
    expect(validateRules([ok, { ...ok, pattern: "" }])).toBe(false);
  });
});
