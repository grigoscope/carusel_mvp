import test from "node:test";
import assert from "node:assert/strict";
import { initialAccountDialogOpen, mailLinkNeedsAccountRetry, parseAccountEmailLink } from "../.tmp-tests/authLink.js";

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
