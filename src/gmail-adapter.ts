// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer

/**
 * Browser/Gmail-integration abstraction.
 *
 * The rest of the extension (rule matching, storage, notice text) is
 * platform-agnostic. Everything that actually touches Gmail — detecting compose
 * windows, reading recipients, reading and setting the From address, listening
 * for changes, and attaching the notice banner — lives behind this interface so
 * that it can be implemented in different ways (e.g. on top of InboxSDK, or with
 * a vanilla-DOM implementation for browsers where InboxSDK is unavailable).
 */

/** A dismissable notice element attached to a compose window's chrome. */
export interface ComposeNotice {
  /** The element whose content/classes the caller controls. */
  readonly el: HTMLElement;
  /** Remove the notice from the compose UI. */
  destroy(): void;
  /** True once the notice has been destroyed. */
  readonly destroyed: boolean;
}

/**
 * A single open compose window. Recipient/From reads return plain email
 * strings; callbacks are invoked when the corresponding value changes.
 */
export interface ComposeSession {
  /** All recipient emails across To, Cc and Bcc. */
  getRecipients(): string[];
  /** The send-as ("From") addresses available for this compose. */
  getFromChoices(): string[];
  /** The currently selected From address. */
  getCurrentFrom(): string;
  /** Select a From address (must be one of {@link getFromChoices}). */
  setFrom(email: string): void;
  /** Attach a fresh notice element to the compose window. */
  addNotice(): ComposeNotice;

  /** Register a callback fired whenever the recipient set changes. */
  onRecipientsChanged(callback: () => void): void;
  /** Register a callback fired when the From address changes (lowercased). */
  onFromChanged(callback: (emailLower: string) => void): void;
  /** Register a callback fired when the compose window closes. */
  onDestroy(callback: () => void): void;
}

/** Entry point for integrating with Gmail. */
export interface GmailAdapter {
  /** Initialize the integration. Resolves once compose handlers can be run. */
  load(): Promise<void>;
  /** Register a handler invoked for each compose window that opens. */
  onCompose(handler: (compose: ComposeSession) => void): void;
}
