// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import * as InboxSDK from "@inboxsdk/core";
import type ComposeView from "@inboxsdk/core/src/platform-implementation-js/views/compose-view";
import type { ComposeNotice, ComposeSession, GmailAdapter } from "./gmail-adapter";

/**
 * InboxSDK app id. Registered at https://www.inboxsdk.com/register.
 */
const APP_ID = "sdk_GMailReplyTo_6ca39ce6c3";

/** Structural type for the object returned by InboxSDK's addComposeNotice(). */
interface DismissableNotice {
  el: HTMLElement;
  destroy(): void;
  destroyed: boolean;
}

/** Wraps an InboxSDK ComposeView as a platform-agnostic ComposeSession. */
class InboxSdkComposeSession implements ComposeSession {
  constructor(private readonly view: ComposeView) {}

  getRecipients(): string[] {
    return [
      ...this.view.getToRecipients(),
      ...this.view.getCcRecipients(),
      ...this.view.getBccRecipients(),
    ].map((c) => c.emailAddress);
  }

  getFromChoices(): string[] {
    return this.view.getFromContactChoices().map((c) => c.emailAddress);
  }

  getCurrentFrom(): string {
    return this.view.getFromContact().emailAddress;
  }

  setFrom(email: string): void {
    this.view.setFromEmail(email);
  }

  addNotice(): ComposeNotice {
    return this.view.addComposeNotice() as unknown as DismissableNotice;
  }

  onRecipientsChanged(callback: () => void): void {
    // `recipientsChanged` is the primary signal; the granular *ContactAdded
    // events are listened to as well for robustness, since the aggregate event
    // can occasionally be missed.
    this.view.on("recipientsChanged", callback);
    this.view.on("toContactAdded", callback);
    this.view.on("ccContactAdded", callback);
    this.view.on("bccContactAdded", callback);
  }

  onFromChanged(callback: (emailLower: string) => void): void {
    this.view.on("fromContactChanged", (data: { contact: { emailAddress: string } }) => {
      callback(data.contact.emailAddress.toLowerCase());
    });
  }

  onDestroy(callback: () => void): void {
    this.view.on("destroy", callback);
  }
}

/** GmailAdapter implementation backed by InboxSDK (Chrome/Chromium). */
export class InboxSdkAdapter implements GmailAdapter {
  private sdk: Awaited<ReturnType<typeof InboxSDK.load>> | null = null;
  private handler: ((compose: ComposeSession) => void) | null = null;

  async load(): Promise<void> {
    this.sdk = await InboxSDK.load(2, APP_ID);
    this.registerIfReady();
  }

  onCompose(handler: (compose: ComposeSession) => void): void {
    this.handler = handler;
    this.registerIfReady();
  }

  private registerIfReady(): void {
    if (!this.sdk || !this.handler) return;
    const handler = this.handler;
    this.sdk.Compose.registerComposeViewHandler((view: ComposeView) => {
      handler(new InboxSdkComposeSession(view));
    });
  }
}
