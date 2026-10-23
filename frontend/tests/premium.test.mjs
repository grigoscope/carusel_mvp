import test from "node:test";
import assert from "node:assert/strict";
import { premiumQuote } from "../.tmp-tests/premium.js";
import { shouldDeleteSelectedPhoto } from "../.tmp-tests/editorShortcuts.js";

test("monthly and yearly preview prices have the same discount in both currencies", () => {
  for (const currency of ["usd", "rub"]) {
    const monthly = premiumQuote(currency, "monthly");
    const yearly = premiumQuote(currency, "yearly");
    assert.equal(yearly.amount, monthly.amount * 12 * .8);
    assert.equal(yearly.perMonth, monthly.amount * .8);
    assert.equal(yearly.savingsPercent, 20);
  }
});

test("yearly subscription is $96 / 9600 rubles and monthly is $10 / 1000 rubles", () => {
  assert.equal(premiumQuote("usd", "yearly").amount, 96);
  assert.equal(premiumQuote("usd", "monthly").amount, 10);
  assert.equal(premiumQuote("rub", "yearly").amount, 9600);
  assert.equal(premiumQuote("rub", "monthly").amount, 1000);
});

test("Delete and Backspace remove a selected image without modifiers", () => {
  for (const key of ["Delete", "Backspace"]) {
    assert.equal(shouldDeleteSelectedPhoto(key, true, "CANVAS"), true);
    assert.equal(shouldDeleteSelectedPhoto(key, false, "CANVAS"), false);
  }
});
test("text editing must never trigger canvas photo deletion", () => {
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) {
    assert.equal(shouldDeleteSelectedPhoto("Backspace", true, tag), false);
    assert.equal(shouldDeleteSelectedPhoto("Delete", true, tag), false);
  }
  assert.equal(shouldDeleteSelectedPhoto("Delete", true, "DIV", true), false);
  assert.equal(shouldDeleteSelectedPhoto("Delete", true, "BUTTON"), false);
  assert.equal(shouldDeleteSelectedPhoto("Delete", true, "CANVAS", false, true), false);
});
