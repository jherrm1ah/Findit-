import { describe, it, expect } from "vitest";
import { offPlatformSignal } from "./scamSignals";

describe("offPlatformSignal", () => {
  it.each([
    ["Pay directly to my account 0123456789 GTB", /bank account|outside/],
    ["Send the money to my opay 8031234567", /bank account|outside/],
    ["Transfer to this account: 012 345 6789 Zenith", /bank account|outside/],
    ["Let's do it outside FindIt, cheaper", /outside/],
    ["Don't pay through the app, chat me", /outside/],
    ["Chat me on wa.me/2348031234567", /link/],
    ["Order here https://bit.ly/3xyz", /link/],
    ["See www.cheap-phones.ng for more", /link/],
  ])("flags %s", (text, reason) => {
    expect(offPlatformSignal(text)).toMatch(reason);
  });

  it.each([
    "Is this still available?",
    "Yes! I can deliver to Ikeja tomorrow.",
    "Price is 25000, size 42",
    "Call me on 08031234567 when you arrive", // a phone number alone isn't a payment request
    "My store: https://www.shopwithfindit.com/store/ade",
    "Order ref ORD-MTWZQEX6TKH0B0",
    null,
  ])("leaves %s alone", (text) => {
    expect(offPlatformSignal(text)).toBeNull();
  });
});
