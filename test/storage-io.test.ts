// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadConfig,
  saveConfig,
  subscribeRules,
  STORAGE_KEY,
} from "../src/storage";

type ChangeListener = (
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  areaName: string,
) => void;

/** Minimal in-memory stand-in for chrome.storage.sync + onChanged. */
function installFakeChrome() {
  let store: Record<string, unknown> = {};
  const listeners: ChangeListener[] = [];

  const chrome = {
    storage: {
      sync: {
        get: (key: string, cb: (items: Record<string, unknown>) => void) => {
          cb(key in store ? { [key]: store[key] } : {});
        },
        set: (items: Record<string, unknown>, cb: () => void) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            changes[k] = { oldValue: store[k], newValue: v };
            store[k] = v;
          }
          cb();
          listeners.forEach((l) => l(changes, "sync"));
        },
      },
      onChanged: {
        addListener: (l: ChangeListener) => listeners.push(l),
        removeListener: (l: ChangeListener) => {
          const i = listeners.indexOf(l);
          if (i >= 0) listeners.splice(i, 1);
        },
      },
    },
  };

  (globalThis as unknown as { chrome: unknown }).chrome = chrome;
  return {
    reset: () => {
      store = {};
      listeners.length = 0;
    },
  };
}

const fake = installFakeChrome();

describe("storage I/O", () => {
  beforeEach(() => fake.reset());

  it("loadConfig returns the empty default when nothing is stored", async () => {
    const cfg = await loadConfig();
    expect(cfg).toEqual({ version: 1, rules: [] });
  });

  it("round-trips a saved config", async () => {
    await saveConfig({
      version: 1,
      rules: [{ pattern: "*@apache.org", from: "weimer@apache.org", matchSubdomains: true }],
    });
    const cfg = await loadConfig();
    expect(cfg.rules).toHaveLength(1);
    expect(cfg.rules[0].from).toBe("weimer@apache.org");
  });

  it("subscribeRules fires with new rules on a sync change and can unsubscribe", async () => {
    const cb = vi.fn();
    const unsubscribe = subscribeRules(cb);

    await saveConfig({ version: 1, rules: [{ pattern: "*@x.com", from: "a@x.com" }] });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toEqual([{ pattern: "*@x.com", from: "a@x.com" }]);

    unsubscribe();
    await saveConfig({ version: 1, rules: [] });
    expect(cb).toHaveBeenCalledTimes(1); // no further calls after unsubscribe
  });
});
