import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createQuarantineWorker } from "./quarantine-scheduler.ts";

test("la quarantaine ne se chevauche pas et ne se réveille plus une fois vide", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  let drained = 0;
  let release;
  const start = createQuarantineWorker(async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { release = resolve; });
    return null;
  }, assert.fail, () => { drained++; });
  start();
  start();
  t.mock.timers.tick(60_000);
  assert.equal(calls, 1);
  release(90_000);
  await setImmediate();
  start();
  t.mock.timers.tick(89_999);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(drained, 1);
  t.mock.timers.tick(86_400_000);
  assert.equal(calls, 2);
  start();
  await setImmediate();
  assert.equal(drained, 2);
});

test("une panne déclenche des reprises espacées, plafonnées puis réinitialisées", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const outage = new Error("database unavailable");
  const retries = [];
  let calls = 0;
  let drained = false;
  const start = createQuarantineWorker(async () => {
    calls++;
    if (calls === 7) return 15_000;
    if (calls === 9) return null;
    throw outage;
  }, (error, delay) => {
    assert.equal(error, outage);
    retries.push(delay);
  }, () => { drained = true; });
  start();
  await setImmediate();
  for (const delay of [60, 120, 240, 480, 900, 900, 15, 60]) {
    const before = calls;
    start();
    t.mock.timers.tick(delay * 1000 - 1);
    assert.equal(calls, before);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(calls, before + 1);
  }
  assert.deepEqual(retries, [60, 120, 240, 480, 900, 900, 60].map(n => n * 1000));
  assert.equal(drained, true);
});
