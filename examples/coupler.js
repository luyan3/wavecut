"use strict";
const Lab = require("../devices.js");

// Compare fixed physical cuts on multiple meshes. Integrate an integer number
// of optical cycles using fractional weights at both edges of the window.
function fluxAt(dx, gap) {
  const config = { ...Lab.defaults("pair"), gap, dx };
  const sample = new Lab.Experiment(config);
  const dt = sample.grid.dt;
  const start = 265, stop = start + 9 * sample.period * dt;
  sample.advance(Math.ceil(stop / dt) + 1);
  const data = sample.recent();
  let a = 0, b = 0;
  for (let k = 0; k < data.length; k += 7) {
    const t = data[k];
    const overlap = Math.max(0, Math.min(t + dt/2, stop) - Math.max(t - dt/2, start));
    a += data[k+3] * overlap;
    b += data[k+4] * overlap;
  }
  return [a, b].map(value => (value / (stop - start)).toFixed(6));
}

console.log("pitch_nm,gap_nm,through_flux,cross_flux");
for (const dx of [.05, .04, .025]) {
  for (const nm of [100, 140, 180, 220, 300]) {
    console.log([Math.round(dx * 1000), nm, ...fluxAt(dx, nm / 1000)].join(","));
  }
}
