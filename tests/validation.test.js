"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Grid } = require("../yee.js");
const Lab = require("../devices.js");

const n1 = 1.44, n2 = 2.8;
const uniform = { width: 14, height: 0, dx: .05, wavelength: 1.55, launch: 1, eps: () => n1 * n1 };
const delta = (a, b, tolerance) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}, tolerance ${tolerance}`);

// Project on the sampled sine and cosine, including the cross term for a
// non-integer number of periods. The reference phase is set by the caller.
function quadratures(grid, index, shift) {
  let ss = 0, sc = 0, cc = 0, sx = 0, cx = 0;
  while (grid.tick * grid.dt < 440) {
    grid.step();
    if (grid.tick * grid.dt < 275) continue;
    const phase = grid.tick * grid.omega - shift;
    const s = Math.sin(phase), c = Math.cos(phase);
    const v = grid.field[index];
    ss += s * s; sc += s * c; cc += c * c; sx += s * v; cx += c * v;
  }
  return [(cc * sx - sc * cx) / (ss * cc - sc * sc), (ss * cx - sc * sx) / (ss * cc - sc * sc)];
}

test("Courant and dielectric guards reject unsupported inputs", () => {
  for (const S of [0, 1 / Math.sqrt(2), .9, NaN])
    assert.throws(() => new Grid({ ...uniform, S }));
  assert.throws(() => new Grid({ ...uniform, eps: () => .99 }));
});

test("plane wave agrees with Yee dispersion at a distant field sample", () => {
  const g = new Grid(uniform);
  const q = 2 * Math.asin(n1 * Math.sin(g.omega / 2) / g.S);
  const k = g.index(10);
  const [real, imag] = quadratures(g, k, q * (k - g.source));
  delta(real, 1, .0001);
  delta(imag, 0, .0001);
});

test("normal-incidence pulse reflection from the PML stays below 0.01% in field", () => {
  const near = new Grid({ ...uniform, pulse: true });
  const far = new Grid({ ...uniform, pulse: true, width: 40 });
  const k = near.index(8);
  let incident = 0, echo = 0;
  while (near.tick * near.dt < 220) {
    near.step(); far.step();
    incident = Math.max(incident, Math.abs(far.field[k]));
    echo = Math.max(echo, Math.abs(near.field[k] - far.field[k]));
  }
  assert.ok(incident > .9);
  assert.ok(echo / incident < .0001);
  console.log("Normal PML echo / incident (peak fields)", echo / incident);
});

test("normal Fresnel reflection approaches the continuum at second order", () => {
  const exact = (n1 - n2) / (n1 + n2);
  let previous = Infinity;
  for (const dx of [.05, .025, .0125]) {
    const g = new Grid({ ...uniform, dx, eps: x => (x <= 7 ? n1 : n2) ** 2 });
    const k = g.index(.50), interfaceX = g.index(7) + .5;
    const q1 = 2 * Math.asin(n1 * Math.sin(g.omega / 2) / g.S);
    const q2 = 2 * Math.asin(n2 * Math.sin(g.omega / 2) / g.S);
    const discrete = Math.sin((q1 - q2) / 2) / Math.sin((q1 + q2) / 2);
    const [real, imag] = quadratures(g, k, q1 * (2 * interfaceX - g.source - k));
    delta(real, discrete, .0001);
    delta(imag, 0, .0001);
    const error = Math.abs(real - exact);
    assert.ok(error < previous / 3.6);
    previous = error;
    console.log("Fresnel field", dx, real, "continuum", exact);
  }
  assert.ok(previous < .001);
});

test("slab mode effective index approaches the even TE slab root", () => {
  const k = 2 * Math.PI / 1.55;
  const half = .21, V = k * half * Math.sqrt(n2 * n2 - n1 * n1);
  let lo = 0, hi = Math.min(Math.PI / 2, V);
  for (let i = 0; i < 60; i++) {
    const u = (lo + hi) / 2;
    if (u * Math.tan(u) < Math.sqrt(V * V - u * u)) lo = u;
    else hi = u;
  }
  const exact = Math.sqrt(n2 * n2 - (lo / half / k) ** 2);
  let previous = Infinity;
  for (const dx of [.05, .04, .025]) {
    const config = { ...Lab.defaults("guide"), dx };
    const { port } = Lab.layout(config);
    const g = new Grid({ ...uniform, width: 2, height: 3, dx, eps: (_, y) => port(y) });
    const simulated = g.mode.q / (k * dx);
    const error = Math.abs(simulated - exact);
    assert.ok(error < previous);
    previous = error;
    console.log("Slab mode", dx, simulated, "continuum", exact);
  }
  assert.ok(previous < .009);
});

test("2-D guided CW has unit normalized flux, correct phase, and little backward leakage", () => {
  const { port } = Lab.layout(Lab.defaults("guide"));
  const g = new Grid({ ...uniform, width: 6, height: 3, eps: (_, y) => port(y) });
  const k = g.index(4), back = g.index(.5);
  let power = 0, leakage = 0, maxError = 0, count = 0;
  for (let i = 0; i < 1500; i++) {
    const before = g.flux(k, 16);
    g.magnetic();
    if (i >= 900) {
      power += before + g.flux(k, 16);
      const expected = Math.sin(i * g.omega - g.mode.q * (k % g.nx - g.source));
      maxError = Math.max(maxError, Math.abs(g.field[k] - expected));
      leakage = Math.max(leakage, Math.abs(g.field[back]));
      count++;
    }
    g.electric();
  }
  delta(power / count, 1, .01);
  assert.ok(maxError < .001);
  assert.ok(leakage < .001);
});

test("all five designs have passive dielectric maps and two valid probes", () => {
  for (const name of Object.keys(Lab.devices)) {
    const run = new Lab.Experiment(Lab.defaults(name));
    assert.ok(run.grid.eps.every(eps => Number.isFinite(eps) && eps >= 1));
    assert.equal(run.probes.length, 2);
    run.advance(2);
    assert.ok(run.recent().slice(0, 5).every(x => x === 0));
  }
});

test("symmetric splitter maintains equal signed output fields and power", () => {
  const run = new Lab.Experiment(Lab.defaults("block"));
  run.advance(2400);
  const [time, a, b, , , powerA, powerB] = run.recent(1);
  delta(time, 2399 * run.grid.dt, 1e-9);
  delta(a, b, .0001);
  delta(powerA, powerB, .0001);
  assert.ok(powerA > .15 && powerA < .51);
  run.place(0, 16, 1);
  assert.equal(run.recent().length, 0);
  run.advance(2);
  assert.ok(Number.isNaN(run.recent(1)[5]));
});
