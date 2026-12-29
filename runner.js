/*
 * The page requests at most one time block at a time. No wall-clock step is
 * skipped when drawing is slow. Changing geometry discards the old worker.
 */
function runExperiment(Lab, send) {
  let sample;
  return function handle({ data }) {
    const { request, count = 0, moves = [] } = data;
    if (request === "init") sample = new Lab.Experiment(data.config);
    for (const [id, x, y] of moves) sample.place(id, x, y);
    const g = sample.grid;
    if (request === "save") {
      const { config, probes, window } = sample;
      const records = sample.recent();
      send({ request, records, config, probes, window, dt: g.dt, tick: g.tick,
        dx: g.dx, nEff: g.mode.q * config.wavelength / (2 * Math.PI * g.dx) },
        [records.buffer]);
      return;
    }

    sample.advance(count);
    const field = g.field.slice(), level = sample.level.slice();
    const records = sample.recent(Math.ceil(48 / g.dt));
    const buffers = [field.buffer, level.buffer, records.buffer];
    const frame = { request, field, level, records, tick: g.tick, probes: sample.probes, samples: sample.samples };
    if (request === "init") {
      const eps = g.eps.slice();
      frame.grid = { eps, nx: g.nx, ny: g.ny, dx: g.dx, dt: g.dt,
        launch: (g.source - g.pml) * g.dx, top: sample.top,
        pml: g.pml, S: g.S, window: sample.window };
      buffers.push(eps.buffer);
    }
    send(frame, buffers);
  };
}

function createSolver(onframe, onerror) {
  // A blob allows direct file:// use without a package bundler or a server.
  const js = '"use strict"; self.onmessage=(' + runExperiment + ')((' + chipLab +
    ')((' + yeeKernel + ')()), (data,buffers)=>self.postMessage(data,buffers));';
  const url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = e => onframe(e.data);
  worker.onerror = onerror;
  return {
    ask: data => worker.postMessage(data),
    close: () => { worker.terminate(); URL.revokeObjectURL(url); }
  };
}
