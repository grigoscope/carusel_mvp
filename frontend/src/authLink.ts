/** Hash-only email actions: tokens never go in the HTTP request URL. */
export type AccountEmailLink = {mode: "verify" | "reset"; token: string};

/** Do not interpret arbitrary fragments as account credentials. */
export function parseAccountEmailLink(fragment: string): AccountEmailLink | null {
  const match = /^#(verify-email|reset-password)=([A-Za-z0-9_-]{32,256})$/.exec(fragment);
  if (!match) return null;
  return {mode: match[1] === "verify-email" ? "verify" : "reset", token: match[2]};
}

/** Capturing the link immediately lets the parent open the account modal. */
export function initialAccountDialogOpen(fragment: string): boolean {
  return parseAccountEmailLink(fragment) !== null;
}

/** Distinguish a broken email deep-link flow from accounts intentionally off. */
export function mailLinkNeedsAccountRetry(
  link: AccountEmailLink | null,
  checked: boolean,
  enabled: boolean
): boolean {
  return link !== null && checked && !enabled;
}

/** Hash-only navigation into a mounted SPA must still trigger email actions. */
export function watchAccountEmailLinks(
  target: EventTarget,
  currentFragment: () => string,
  onLink: (link: AccountEmailLink) => void
): () => void {
  const onHashChange = () => {
    const link = parseAccountEmailLink(currentFragment());
    if (link) onLink(link);
  };
  target.addEventListener("hashchange", onHashChange);
  return () => target.removeEventListener("hashchange", onHashChange);
}

/** One-use email confirmation must not depend on the dialog's lifecycle. */
export function shouldAttemptEmailVerification(
  link: AccountEmailLink | null,
  accountsAvailable: boolean,
  previouslyAttemptedToken: string | null
): boolean {
  return accountsAvailable && link?.mode === "verify" &&
    link.token !== previouslyAttemptedToken;
}
