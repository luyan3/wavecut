# Wavecut

[**Open the workbench**](https://luyan3.github.io/wavecut/)　 [中文实验手册](docs/zh-CN.md) · [8 photonics labs · 硅光实验手册](https://luyan3.github.io/mzi-studio/labs/#wavecut)

Launch a guided wave into two apertures, change the index on one arm, and follow an interference minimum across the slab. Drag either probe into the minimum to see what happens to the field and the power crossing the probe.

Wavecut solves the **two-dimensional time-domain Maxwell equations** in a browser worker. The field, the two oscilloscope traces and the flux readings all come from the same advancing Yee grid.

[![Wavecut showing two waveguide arms feeding an open slab and two movable flux probes](docs/field.png)](https://luyan3.github.io/wavecut/)

Download the repository and open `index.html` for offline use. The app needs a modern browser with canvas and local Web Workers. The simulation runs on your CPU without a build step, package installation or external services.

## Five experiments

| Device | Try this | What to watch |
| --- | --- | --- |
| Two apertures | Choose **Envelope**, then change **Upper arm Δn** from 0 to 0.2. | A 2.2 µm index patch changes the relative phase at the openings. The fringes shift. |
| Coupler | Set the length to 6 µm. Compare 100, 140 and 220 nm gaps. | The cross port B can get brighter when the gap increases. See the [grid comparison](#a-coupler-on-three-grids). |
| MMI | Vary the width or length of the multimode section. | The two output cuts stay symmetric while the fraction captured by the guides changes. |
| [Ring](https://luyan3.github.io/wavecut/?device=ring&source=pulse) | Choose **Pulse**, then watch the lower bus after the first through pulse. | Energy leaves the cavity over successive round trips. B faces left on the drop bus. |
| Straight | Choose **Continuous** and compare A with B. | The two fields have a phase delay. Their averaged fluxes should both approach 100%. |

## Reading the drawing

- **E<sub>z</sub>** shows the signed out-of-plane electric field. Orange is positive, blue negative. **Envelope** displays $\sqrt{2\langle E_z^2\rangle}$ with an exponential time constant of three carrier periods. Both color scales are nonlinear and saturate at unit amplitude. **Index** shows the sampled dielectric profile.
- The drawing spans **19.2 × 10.8 µm**. On desktop, the top and right rulers have 0.2 µm ticks. The origin is halfway up the left edge. Hover to read position, local index and instantaneous field.
- Drag **A** or **B** to move a probe. Arrow keys move one mesh cell, Shift plus an arrow moves ten. Each trace samples the field at the center of its bar. The last 48 fs share a vertical scale, shown above the traces. Moving a probe starts a fresh recording for both.
- **Mean flux** integrates the normal Poynting component along each bar, then averages over approximately three optical cycles. Positive flow follows the arrow. The aperture is 0.60 µm in the two-aperture experiment and 1.40 µm elsewhere. A local flux can include radiation and reflections.
- The denominator is the incident continuous-wave mode power, including in pulse mode. Percentages are local flux ratios. They can be negative or briefly exceed 100%. Determining modal transmission or pulse energy would require additional processing.

[How long should the probes record a pulse?](https://github.com/luyan3/wavecut/issues/1) · 脉冲能量要积分到什么时候？

Continuous mode advances quickly to 240 fs before slowing down. This gives the field time to traverse the drawing. A ring can require many more cycles to settle. **Restart** launches from zero. Press **Space** on the background to pause or resume. The step button advances exactly one Yee time step. Playback speed changes how often the solver advances, leaving the physical time step fixed. With reduced motion enabled, the first continuous-wave view pauses after the initial calculation.

## A coupler on three grids

At 1550 nm, two 420 nm wide guides run parallel for 6 µm. The input is on the upper guide. The table shows the **simulated cross-port flux** at B, averaged over nine cycles starting at 265 fs.

| Edge gap | 50 nm grid | 40 nm grid | 25 nm grid |
| ---: | ---: | ---: | ---: |
| 100 nm | 70.28% | 71.16% | 73.33% |
| 140 nm | 98.11% | 97.99% | 97.81% |
| 180 nm | 81.02% | 79.56% | 78.32% |
| 220 nm | 51.86% | 51.73% | 50.54% |
| 300 nm | 16.16% | 16.04% | 15.50% |

For this length, the largest cross-port reading among the five samples occurs at 140 nm on every grid. The 100 nm gap is just two cells wide on the coarsest grid. Its result shifts by about three percentage points on refinement. These numbers are a reproducible numerical example, with no calibration to a fabricated device.

## Export and replay

**Export** pauses the solver. CSV records simulation time in femtoseconds, both central fields, both signed instantaneous fluxes, and both running means. Flux columns use fractions of incident power. Means stay blank until one full averaging window has elapsed. JSON includes the same rows, configuration, probe positions, aperture weights, time step and step count. PNG saves an annotated field drawing.

The recording keeps the most recent 16,384 samples since the last probe move. The plotted field is at the current integer step. The last flux sample is one step earlier because time centering requires the next magnetic half step.

Use Node.js 20+ from the repository root for independent checks. No npm packages are needed.

~~~sh
node --test
node examples/coupler.js
node examples/replay.js path/to/wavecut-fork.json
~~~

The coupler sweep runs 15 full simulations and can take several minutes. Replay runs the exported circuit from time zero and compares its samples with the recording. For a long run, replay time scales with the full step count even when only the tail of the recording remains.

## Numerical method

The [solver](yee.js) uses a staggered TMz grid with fields $E_z$, $Z_0 H_x$ and $Z_0 H_y$. Magnetic samples are offset by half a cell and half a time step. The update follows [Yee, IEEE Transactions on Antennas and Propagation, 1966](https://doi.org/10.1109/TAP.1966.1138693). All materials are nonmagnetic. The Courant number is 0.68, below the two-dimensional vacuum limit $1/\sqrt{2}$.

$$
\Delta t = 0.68\,\Delta x/c,\qquad
\epsilon_r\partial_t E_z = c\left[\partial_x (Z_0H_y)-\partial_y (Z_0H_x)\right].
$$

- **Dielectrics.** [Device layouts](devices.js) use nominal indices 2.80 and 1.44. The cell permittivity averages the vertical overlap of the guides at four horizontal sample points. The drawn contour follows the sampled dielectric.
- **Injection.** Inverse iteration finds the fundamental mode of an isolated input guide on the discrete transverse grid. Its peak electric amplitude is 1. An electric and a magnetic correction launch it to the right using a total-field/scattered-field interface. The short strip left of the source contains only scattered fields. See [Schneider, *Understanding the FDTD Method*, §8.5](https://eecs.wsu.edu/~schneidj/ufdtd/).
- **Source spectrum.** Continuous excitation turns on over five periods with a sine-squared ramp. The Gaussian packet peaks at nine periods and has an amplitude standard deviation of 1.8 periods. The profile and impedance match the carrier. Off-center frequency components can launch some backward radiation.
- **Boundary.** A cubic [Bérenger split-field PML](https://doi.org/10.1006/jcph.1994.1159) extends at least 0.9 µm outside each visible edge. Electric and magnetic damping rates match at staggered coordinates. The outermost electric nodes are fixed to zero.
- **Measurement.** The solver interpolates $H_y$ from the two adjacent edges and both adjacent half steps. The signed flux uses $-E_z H_y$ and fractional weights on the aperture endpoints. A carrier-mode reference uses the same spatial and temporal interpolation factors.

This is a scalar-polarization, two-dimensional model of a planar circuit. It does not resolve vertical confinement or polarization mixing in a silicon stack. Material dispersion, absorption, thermal diffusion, nonlinearities and fabrication variability are omitted. The specified index offset is an ideal perturbation. It has no implied heater voltage. Check grid convergence, transient duration and probe position before drawing quantitative conclusions.

## Checks

[The numerical tests](tests/validation.test.js) include a one-dimensional plane-wave reduction exercising the same x updates and PML as the full code. The two-dimensional tests cover guided propagation, source leakage and splitter symmetry.

| Check | Result |
| --- | --- |
| Peak normal-incidence PML echo compared with a longer reference domain | $3.82\times10^{-6}$ of incident peak field at 50 nm pitch |
| Signed Fresnel reflection, $n_1=1.44$, $n_2=2.80$ | −0.33465, −0.32411 and −0.32159 at 50, 25 and 12.5 nm. Continuum value −0.32075 |
| Slab mode index, 420 nm core at 1550 nm | 2.54350, 2.53563 and 2.52731 at 50, 40 and 25 nm. Continuum value 2.52048 |
| Straight guide | Mean flux within 1% of unity. Backward field below 0.001 in the test window |
| Center-fed MMI | A and B fields and fluxes agree within $10^{-4}$ after 2,400 steps |

The normal-incidence echo test characterizes one pulse and boundary orientation. It gives no bound on grazing waves, corners or a long-lived ring resonance.

## License

[MIT](LICENSE) © 2026 luyan3.
