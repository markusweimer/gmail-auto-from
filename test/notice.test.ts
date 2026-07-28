// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { describe, it, expect } from "vitest";
import { fromNoticeText } from "../src/notice";

describe("fromNoticeText", () => {
  it("includes the target address and the matched pattern", () => {
    const text = fromNoticeText({
      pattern: "*@apache.org",
      from: "weimer@apache.org",
      matchSubdomains: true,
    });
    expect(text).toContain("weimer@apache.org");
    expect(text).toContain("*@apache.org");
  });
});
