import assert from "node:assert/strict";
import test from "node:test";
import { FixedWindowRateLimiter } from "./rate-limit.ts";

test("permite hasta el límite y luego bloquea", () => {
  const limiter = new FixedWindowRateLimiter(2, 60_000);
  assert.equal(limiter.consume("ip:1", 0).allowed, true);
  assert.equal(limiter.consume("ip:1", 1).allowed, true);
  const blocked = limiter.consume("ip:1", 2);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds > 0);
});

test("cada llave tiene su propio cupo", () => {
  const limiter = new FixedWindowRateLimiter(1, 60_000);
  assert.equal(limiter.consume("ip:1", 0).allowed, true);
  assert.equal(limiter.consume("ip:1", 1).allowed, false);
  assert.equal(limiter.consume("ip:2", 2).allowed, true);
});

test("la ventana se reinicia", () => {
  const limiter = new FixedWindowRateLimiter(1, 1_000);
  assert.equal(limiter.consume("ip:1", 0).allowed, true);
  assert.equal(limiter.consume("ip:1", 999).allowed, false);
  assert.equal(limiter.consume("ip:1", 1_000).allowed, true);
});

test("prune elimina llaves vencidas", () => {
  const limiter = new FixedWindowRateLimiter(1, 1_000);
  limiter.consume("ip:1", 0);
  limiter.consume("ip:2", 500);
  assert.equal(limiter.size, 2);
  limiter.prune(1_000);
  assert.equal(limiter.size, 1);
  limiter.prune(1_500);
  assert.equal(limiter.size, 0);
});

test("respeta el máximo de llaves", () => {
  const limiter = new FixedWindowRateLimiter(1, 60_000, 2);
  limiter.consume("ip:1", 0);
  limiter.consume("ip:2", 1);
  limiter.consume("ip:3", 2);
  assert.equal(limiter.size, 2);
});
