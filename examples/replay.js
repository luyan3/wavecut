"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { Experiment, history } = require("../devices.js");

const file = process.argv[2];
if (!file) throw new Error("Supply the JSON file from Export.");
const { config, rows, probes, tick, dt, window } = JSON.parse(fs.readFileSync(file, "utf8"));
assert.ok(Number.isSafeInteger(tick) && tick > 0);
assert.ok(rows.length > 0 && rows.length <= history && rows.length <= tick);
assert.equal(probes.length, 2);
const run = new Experiment(config);
assert.equal(dt, run.grid.dt);
assert.equal(window, run.window);
// Probes are passive. Setting their final positions from time zero reproduces
// all raw samples, including a trace captured after dragging one of the probes.
probes.forEach(({ x, y }, id) => run.place(id, x, y));
run.advance(tick);
const replay = run.recent(rows.length);
let maxError = 0;
rows.forEach((row, index) => {
  assert.equal(row.length, 7);
  row.forEach((value, column) => {
    // The running mean is undefined until the first window after a probe move.
    if (column >= 5 && value === null) return;
    assert.ok(Number.isFinite(value));
    const error = Math.abs(value - replay[7 * index + column]);
    assert.ok(error < 2e-5, `Row ${index}, column ${column} differs by ${error}`);
    maxError = Math.max(error, maxError);
  });
});
console.log(`Replayed ${tick} steps, checked ${rows.length} rows. Largest absolute difference ${maxError}`);
