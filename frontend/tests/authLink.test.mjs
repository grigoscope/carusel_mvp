import test from "node:test";
import assert from "node:assert/strict";
import { initialAccountDialogOpen, mailLinkNeedsAccountRetry, parseAccountEmailLink, shouldAttemptEmailVerification, watchAccountEmailLinks } from "../.tmp-tests/authLink.js";
import { syncAccountModal } from "../.tmp-tests/accountModalLifecycle.js";

const token = "k9xZ_".repeat(9);

test("verification email link opens the login-capable verification flow", () => {
  assert.deepEqual(parseAccountEmailLink("#verify-email=" + token),
    {mode:"verify",token});
});

test("reset email link keeps password recovery separate from login", () => {
  assert.deepEqual(parseAccountEmailLink("#reset-password=" + token),
    {mode:"reset",token});
});

test("malformed, unknown and short fragments never trigger account actions", () => {
  for (const fragment of [
    "", "#verify-email=bad", "#reset-password=bad",
    "#verify-email=" + token + "&next=https://external.test",
    "#verify-email=" + token + "%2F", "#somewhere=" + token,
    "#verify-email=" + "a".repeat(257)
  ]) {
    assert.equal(parseAccountEmailLink(fragment),null,fragment);
  }
});

test("email links open account dialog before async feature probing or child effects", () => {
  assert.equal(initialAccountDialogOpen("#verify-email=" + token), true);
  assert.equal(initialAccountDialogOpen("#reset-password=" + token), true);
  assert.equal(initialAccountDialogOpen("#unrelated"), false);
  assert.equal(initialAccountDialogOpen(""), false);
});

test("email link explicitly offers retry when accounts API is unavailable", () => {
  const link = parseAccountEmailLink("#verify-email=" + token);
  assert.equal(mailLinkNeedsAccountRetry(link, false, false), false);
  assert.equal(mailLinkNeedsAccountRetry(link, true, false), true);
  assert.equal(mailLinkNeedsAccountRetry(link, true, true), false);
  assert.equal(mailLinkNeedsAccountRetry(null, true, false), false);
});

test("verification runs at app level once, independent of modal visibility", () => {
  const link = parseAccountEmailLink("#verify-email=" + token);
  assert.equal(shouldAttemptEmailVerification(link, false, null), false);
  assert.equal(shouldAttemptEmailVerification(link, true, null), true);
  assert.equal(shouldAttemptEmailVerification(link, true, token), false,
    "StrictMode effect replay must not consume the token twice");
  assert.equal(shouldAttemptEmailVerification({mode:"reset",token},true,null),false);
  assert.equal(shouldAttemptEmailVerification(null,true,null),false);
});

test("email links navigate into an already mounted SPA without page reload", () => {
  const target = new EventTarget();
  let fragment = "";
  const seen = [];
  const unsubscribe = watchAccountEmailLinks(target, () => fragment, link => seen.push(link));
  fragment = "#verify-email=" + token;
  target.dispatchEvent(new Event("hashchange"));
  fragment = "#irrelevant";
  target.dispatchEvent(new Event("hashchange"));
  fragment = "#reset-password=" + token;
  target.dispatchEvent(new Event("hashchange"));
  assert.deepEqual(seen, [
    {mode:"verify",token},
    {mode:"reset",token}
  ]);
  unsubscribe();
  target.dispatchEvent(new Event("hashchange"));
  assert.equal(seen.length,2,"unmounted app must remove hashchange listener");
});

test("account dialog stays open on repeated React effect setup", () => {
  const calls = {show:0,close:0};
  const node = {
    open:false,
    showModal() { calls.show++; this.open = true; },
    close() { calls.close++; this.open = false; }
  };
  syncAccountModal(node, true);
  syncAccountModal(node, true); // React StrictMode replays this effect.
  assert.equal(node.open,true);
  assert.deepEqual(calls,{show:1,close:0});
  syncAccountModal(node,false);
  syncAccountModal(node,false);
  assert.deepEqual(calls,{show:1,close:1});
});
