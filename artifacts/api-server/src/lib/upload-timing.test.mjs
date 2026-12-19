import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { observeUploadResponse } from "./upload-timing.ts";

function simulate(phase, statusCode, finished = true) {
  const response = Object.assign(new EventEmitter(), { statusCode, writableFinished: finished });
  const rows = [];
  observeUploadResponse(response, phase, performance.now() - 200, 512, row => rows.push(row));
  if (finished) response.emit("finish");
  response.emit("close");
  return rows;
}

test("un dépôt confirmé produit un seul total, après réception du fichier", () => {
  const transfer = simulate("transfer", 204);
  assert.deepEqual(transfer.map(item => item.operation), ["upload_transfer"]);
  assert.equal(transfer[0].bytesProcessed, 512);
  const result = simulate("completion", 200);
  assert.equal(result.length, 1);
  assert.equal(result[0].operation, "upload_total");
  assert.equal(result[0].success, true);
  assert.ok(result[0].durationMs >= 200);
});

test("un transfert interrompu ou refusé compte un seul échec sans octets réussis", () => {
  for (const rows of [simulate("transfer", 413), simulate("transfer", 200, false)]) {
    assert.deepEqual(rows.map(item => item.operation), ["upload_transfer", "upload_total"]);
    assert.ok(rows.every(item => !item.success && item.bytesProcessed === 0));
  }
  assert.equal(simulate("completion", 423)[0].success, false);
});
