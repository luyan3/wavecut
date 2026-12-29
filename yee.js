/*
 * 2-D TMz FDTD in a nonmagnetic, nondispersive dielectric.
 * Ez lives on integer nodes, Z0 Hx / Z0 Hy on upper / right edges.
 * Storage order is x-fastest, with y increasing upwards.
 * Lengths in µm, time in fs. The factory also runs inside a local Web Worker.
 */
function yeeKernel() {
  "use strict";

  const c = 0.299792458; // vacuum speed of light in µm/fs
  const tau = 2 * Math.PI;
  const squared = x => x * x;

  function layer(n, thickness, S, offset) {
    const decay = new Float32Array(n);
    const drive = new Float32Array(n);
    // Cubic profile. Matched electric and magnetic damping rates.
    // R is a continuum design parameter, not a measured reflection.
    const R = 1e-7;
    const peak = -4 * S * Math.log(R) / (2 * thickness);
    for (let i = 0; i < n; i++) {
      const d = Math.min(i + offset, n - 1 - (i + offset));
      const h = 0.5 * peak * Math.max(0, 1 - d / thickness) ** 3;
      decay[i] = (1 - h) / (1 + h);
      drive[i] = 1 / (1 + h);
    }
    return { decay, drive };
  }

  // Compute the largest eigenpair of the discrete transverse Helmholtz
  // operator. A positive shift above its spectrum makes the tridiagonal
  // factorization positive definite. Reuse that factorization at each step.
  function mode(eps, omega, S) {
    const n = eps.length;
    const k2 = squared(2 * Math.sin(omega / 2) / S);
    const shift = Math.max(...eps) * k2 + 1e-4;
    const u = new Float64Array(n).fill(1);
    const inv = new Float64Array(n);
    let eigen;
    if (n === 1) {
      eigen = k2 * eps[0]; // invariant transverse direction
    } else {
      for (let j = 1; j < n - 1; j++) {
        inv[j] = 1 / (shift + 2 - eps[j] * k2 - inv[j - 1]);
      }
      u[0] = u[n - 1] = 0;
      for (let iter = 0; iter < 48; iter++) {
        for (let j = 1; j < n - 1; j++) u[j] = (u[j] + u[j - 1]) * inv[j];
        let norm = 0;
        for (let j = n - 2; j > 0; j--) {
          u[j] += u[j + 1] * inv[j];
          norm = Math.max(norm, Math.abs(u[j]));
        }
        for (let j = 1; j < n - 1; j++) u[j] /= norm;
      }
      let num = 0, den = 0;
      for (let j = 1; j < n - 1; j++) {
        num += u[j] * (u[j - 1] + (k2 * eps[j] - 2) * u[j] + u[j + 1]);
        den += u[j] * u[j];
      }
      eigen = num / den;
    }
    if (!(eigen > 0 && eigen < 4)) throw new Error("No propagating launch mode on this grid");
    const q = 2 * Math.asin(Math.sqrt(eigen) / 2);
    const admittance = S * Math.sin(q / 2) / Math.sin(omega / 2);
    // The same half-cell/half-step collocation factors used by flux().
    const power = 0.5 * admittance * Math.cos(q / 2) * Math.cos(omega / 2) *
      u.reduce((sum, v) => sum + v * v, 0);
    return { u, q, admittance, power };
  }

  class Grid {
    constructor({ width, height, dx, wavelength, eps, launch, port,
      pulse = false, S = 0.68, pml = 18 }) {
      if (![width, height, dx, wavelength, launch, S].every(Number.isFinite) ||
          !Number.isInteger(pml) || pml < 4 || dx <= 0 || width <= 0 || height < 0 ||
          wavelength < 4 * dx || S <= 0 || S >= 1 / Math.sqrt(2))
        throw new RangeError("Invalid FDTD dimensions, wavelength, PML or Courant number");
      const nx = Math.round(width / dx) + 1 + 2 * pml;
      // height=0 is the plane-wave reduction. It exercises the same x update
      // and PML as the two-dimensional code without transverse derivatives.
      const ny = height === 0 ? 1 : 2 * Math.round(height / (2 * dx)) + 1 + 2 * pml;
      if (nx * ny > 4e6 || nx < 2 * pml + 4) throw new RangeError("Grid size");
      const source = pml + Math.round(launch / dx);
      if (source <= pml || source >= nx - pml - 1) throw new RangeError("Source position");
      const n = nx * ny;
      const dt = S * dx / c;
      const omega = tau * S * dx / wavelength;
      const ct = (ny - 1) / 2;
      Object.assign(this, { nx, ny, pml, dx, S, dt, omega, ct, pulse, source,
        tick: 0, field: new Float32Array(n), hx: new Float32Array(n),
        hy: new Float32Array(n), split: new Float32Array(n),
        ce: new Float32Array(n), eps: new Float32Array(n) });

      const section = new Float64Array(ny);
      for (let j = 0; j < ny; j++) {
        const y = (j - ct) * dx;
        for (let i = 0; i < nx; i++) {
          const value = eps((i - pml) * dx, y);
          if (!(Number.isFinite(value) && value >= 1)) throw new RangeError("Permittivity");
          this.eps[j * nx + i] = value;
          this.ce[j * nx + i] = S / value;
        }
        section[j] = port ? port(y) : this.eps[j * nx + source];
      }
      this.mode = mode(section, omega, S);
      this.xe = layer(nx, pml, S, 0);
      this.xh = layer(nx, pml, S, .5);
      this.ye = layer(ny, pml, S, 0);
      this.yh = layer(ny, pml, S, .5);
      if (ny === 1) this.ye.decay[0] = this.ye.drive[0] = 1;
    }

    index(x, y = 0) {
      const i = this.pml + Math.round(x / this.dx);
      const j = this.ct + Math.round(y / this.dx);
      if (i < 0 || i >= this.nx || j < 0 || j >= this.ny) throw new RangeError("Outside grid");
      return j * this.nx + i;
    }

    signal(angle) {
      const cycles = angle / tau;
      const env = this.pulse
        ? Math.exp(-0.5 * squared((cycles - 9) / 1.8))
        : cycles < 5 ? squared(Math.sin(Math.PI * cycles / 10)) : 1;
      return Math.sin(angle) * env;
    }

    // First half step. Hy at i+1/2 to the left of the launcher stores only
    // the scattered field. Subtract the incident electric field from its curl.
    magnetic() {
      const { nx, ny, S, field: e, hx, hy, xh, yh, mode, source } = this;
      const incident = S * this.signal(this.tick * this.omega);
      const ax = xh.decay, bx = xh.drive;
      for (let j = 0; j < ny; j++) {
        const base = j * nx;
        const a = yh.decay[j], b = S * yh.drive[j];
        if (j < ny - 1) {
          for (let k = base; k < base + nx; k++) {
            hx[k] = a * hx[k] - b * (e[k + nx] - e[k]);
          }
        }
        for (let i = 0, k = base; i < nx - 1; i++, k++) {
          hy[k] = ax[i] * hy[k] + S * bx[i] * (e[k + 1] - e[k]);
        }
        hy[base + source - 1] -= incident * mode.u[j];
      }
    }

    // Bérenger split Ez only in the absorber. Tangential E is zero on the
    // last outer nodes, behind the PML. No damping is applied in the sample.
    electric() {
      const { nx, ny, pml, field: e, hx, hy, ce, split, xe, ye, mode, source } = this;
      const { q, admittance, u } = mode;
      const incident = admittance * this.signal((this.tick + 0.5) * this.omega + q / 2);
      const ax = xe.decay, bx = xe.drive;
      const invariant = ny === 1;
      const start = invariant ? 0 : 1;
      for (let j = start; j < ny - start; j++) {
        const base = j * nx;
        const a = ye.decay[j], b = ye.drive[j];
        const edge = !invariant && (j < pml || j >= ny - pml);
        // Only the x-directed split sees the x absorber, and vice versa.
        for (let i = 1; i < nx - 1; i++) {
          const k = base + i;
          const dxH = hy[k] - hy[k - 1];
          const dyH = invariant ? 0 : hx[k] - hx[k - nx];
          if (!edge && i >= pml && i < nx - pml) {
            e[k] += ce[k] * (dxH - dyH);
          } else {
            const xPart = ax[i] * split[k] + bx[i] * ce[k] * dxH;
            const yPart = a * (e[k] - split[k]) - b * ce[k] * dyH;
            e[k] = xPart + yPart;
            split[k] = xPart;
          }
        }
        // Complete the incident Hy missing from the total-field side.
        e[base + source] += ce[base + source] * incident * u[j];
      }
      this.tick++;
    }

    step() { this.magnetic(); this.electric(); }

    // A normal-to-x cut. Collocate Hy in space and time by averaging both
    // edges on the adjacent half steps. Units are incident CW power fractions.
    flux(k, radius, direction = 1, edgeWeight = 1) {
      let value = 0;
      for (let row = -radius; row <= radius; row++) {
        const v = k + row * this.nx;
        const weight = Math.abs(row) === radius ? edgeWeight : 1;
        value -= weight * this.field[v] * (this.hy[v - 1] + this.hy[v]);
      }
      return direction * value / (4 * this.mode.power);
    }
  }
  return { Grid, c, mode };
}
if (typeof module !== "undefined" && module.exports) module.exports = yeeKernel();
