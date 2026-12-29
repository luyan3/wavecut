/* Physical layout, source and sampling. All lengths are in micrometres. */
function chipLab(Yee) {
  "use strict";
  const W = 19.2, H = 10.8, clad = 1.44, core = 2.80, width = .42;
  const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
  const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const devices = {
    fork:  { pitch: [1.2, 5.0, .05, 3.2], bias: [0, .30, .005, 0] },
    pair:  { gap: [.08, .44, .01, .18], length: [3, 9, .1, 6.0] },
    block: { span: [2, 3.6, .02, 2.8], length: [4.2, 11.2, .1, 8.1] },
    ring:  { radius: [1.4, 3.2, .01, 2.2], gap: [.08, .36, .01, .12] },
    guide: { width: [.3, .85, .01, .42], index: [2.2, 3.2, .01, core] }
  };
  function defaults(name = "fork") {
    const config = { name, wavelength: 1.55, dx: .05, pulse: false };
    for (const [key, [, , , val]] of Object.entries(devices[name])) config[key] = val;
    return config;
  }
  function layout(cfg) {
    if (!Object.hasOwn(devices, cfg.name) || ![.05, .04, .025].includes(cfg.dx) ||
        !(cfg.wavelength >= 1.4 && cfg.wavelength <= 1.7))
      throw new Error("Unknown geometry or discretization");
    for (const [key, [lo, hi]] of Object.entries(devices[cfg.name])) {
      if (!Number.isFinite(cfg[key]) || cfg[key] < lo || cfg[key] > hi)
        throw new RangeError("Invalid " + key);
    }

    const { name, pitch, bias, span, length, radius, gap, dx } = cfg;
    const top = name === "pair" ? 1.6 : name === "ring" ? radius + width + gap : 0;
    const w = name === "guide" ? cfg.width : width;
    const n = name === "guide" ? cfg.index : core;
    const launch = .7;
    const probes = {
      fork: [[16.8, 0], [16.8, -1.25]],
      pair: [[17.8, top], [17.8, -top]],
      block: [[17.8, 1.65], [17.8, -1.65]],
      ring: [[17.8, top], [1.4, -top, -1]],
      guide: [[4.2, 0], [16.8, 0]]
    }[name];
    // Exact vertical overlap with an interval centered at yc, width ww.
    const overlap = (y, yc, ww) => clamp((ww / 2 + dx / 2 - Math.abs(y - yc)) / dx, 0, 1);
    const mix = (amount, index = n) => clad * clad + amount * (index * index - clad * clad);
    const port = y => mix(overlap(y, top, w));

    // Symmetric pairs merge to one interval where the two guides overlap.
    function branches(y, off, delta = 0) {
      if (off < w / 2) return mix(overlap(y, 0, 2 * off + w));
      return mix(overlap(y, off, w), n + delta) + mix(overlap(y, -off, w)) - clad * clad;
    }
    function strip(x, y) {
      switch (name) {
        case "fork": {
          if (x >= 10.4) return n * n;
          const off = pitch / 2 * smooth((x - 1.7) / 6.1);
          return branches(y, off, x >= 7.9 && x < 10.1 ? bias : 0);
        }
        case "pair": {
          const g = (w + gap) / 2;
          const f = smooth((Math.abs(x - W / 2) - length / 2) / (W / 2 - length / 2 - 1.7));
          return branches(y, g + (top - g) * f);
        }
        case "block": {
          if (x < 2.2) return port(y);
          if (x < 2.2 + length) return mix(overlap(y, 0, span));
          const f = smooth((x - 2.2 - length) / (W - 4 - length));
          return branches(y, span / 4 + (1.65 - span / 4) * f);
        }
        case "ring": {
          const d = x - W / 2, rr = radius + w / 2, ri = radius - w / 2;
          if (Math.abs(d) > rr) return branches(y, top);
          const outer = Math.sqrt(rr * rr - d * d);
          const inner = Math.sqrt(Math.max(0, ri * ri - d * d));
          const covered = clamp((outer - y) / dx + .5, 0, 1) -
                          clamp((inner - y) / dx + .5, 0, 1) +
                          clamp((-inner - y) / dx + .5, 0, 1) -
                          clamp((-outer - y) / dx + .5, 0, 1);
          return branches(y, top) + covered * (n * n - clad * clad);
        }
        case "guide": return port(y);
      }
    }
    // Average epsilon over the cell using four x samples and exact y overlap.
    const eps = (x, y) => .25 * (strip(x - .375 * dx, y) + strip(x - .125 * dx, y) +
      strip(x + .125 * dx, y) + strip(x + .375 * dx, y));
    return { width: W, height: H, eps, port, launch, probes, top };
  }

  const history = 16384;
  class Experiment {
    constructor(config) {
      const chip = layout(config);
      const grid = new Yee.Grid({ ...chip, dx: config.dx, wavelength: config.wavelength,
        pml: Math.ceil(.9 / config.dx), pulse: config.pulse });
      this.config = { ...config };
      this.grid = grid;
      this.top = chip.top;
      this.probes = [];
      this.period = 2 * Math.PI / grid.omega;
      this.window = Math.round(3 * this.period);
      this.level = new Float32Array(grid.field.length);
      this.decay = 1 - Math.exp(-2 / (this.period * 3));
      this.records = new Float64Array(history * 7);
      for (const [id, [x, y, sign]] of chip.probes.entries()) this.place(id, x, y, sign);
    }

    place(id, x, y, sign = this.probes[id]?.sign ?? 1) {
      if ((id !== 0 && id !== 1) || !Number.isFinite(x) || !Number.isFinite(y))
        throw new RangeError("Probe position");
      const g = this.grid;
      x = clamp(x, 1, W - .2);
      // Fractional endpoint cells keep the physical aperture fixed on refinement.
      const half = this.config.name === "fork" ? .30 : .70;
      const radius = Math.round(half / g.dx);
      const weight = clamp(half / g.dx - radius + .5, 0, 1);
      y = clamp(y, -H / 2 + radius * g.dx, H / 2 - radius * g.dx);
      const k = g.index(x, y);
      this.probes[id] = { k, sign, radius, weight, half,
        x: (k % g.nx - g.pml) * g.dx, y: (Math.floor(k / g.nx) - g.ct) * g.dx };
      this.samples = 0;
      this.sum = [0, 0];
    }

    advance(count) {
      const { grid: g, probes, records, window, sum } = this;
      for (let s = 0; s < count; s++) {
        const off = (this.samples % history) * 7;
        records[off] = g.tick * g.dt;
        for (let i = 0; i < 2; i++) {
          const p = probes[i];
          records[off + 1 + i] = g.field[p.k];
          records[off + 3 + i] = g.flux(p.k, p.radius, p.sign, p.weight);
        }
        g.magnetic();
        for (let i = 0; i < 2; i++) {
          const p = probes[i];
          const flux = records[off + 3 + i] += g.flux(p.k, p.radius, p.sign, p.weight);
          if (this.samples >= window)
            sum[i] -= records[((this.samples - window) % history) * 7 + 3 + i];
          sum[i] += flux;
          records[off + 5 + i] = this.samples + 1 >= window ? sum[i] / window : NaN;
        }
        this.samples++;
        if (g.tick % 2 === 0) {
          const { level, decay } = this, e = g.field;
          for (let k = 0; k < e.length; k++) level[k] += decay * (e[k] * e[k] - level[k]);
        }
        g.electric();
      }
    }

    recent(maximum = history) {
      const count = Math.min(maximum, history, this.samples);
      const result = new Float64Array(count * 7);
      const oldest = this.samples - count;
      for (let i = 0; i < count; i++) {
        const off = ((oldest + i) % history) * 7;
        for (let j = 0; j < 7; j++) result[7 * i + j] = this.records[off + j];
      }
      return result;
    }
  }
  return { W, H, clad, core, width, devices, defaults, layout, Experiment, history };
}

if (typeof module !== "undefined" && module.exports) module.exports = chipLab(require("./yee.js"));
