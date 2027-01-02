(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const Lab = chipLab(yeeKernel());
  const drawing = drawingTools(Lab);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const labels = {
    fork: ["Two apertures", "双孔径"], pair: ["Coupler", "耦合器"], block: ["MMI", "多模干涉"],
    ring: ["Ring", "微环"], guide: ["Straight", "直波导"],
    pitch: ["Arm spacing", "臂间距"], bias: ["Upper arm Δn", "上臂 Δn"],
    length: ["Length", "长度"], gap: ["Gap", "间隙"], span: ["Slab width", "多模区宽度"],
    radius: ["Radius", "半径"], width: ["Width", "宽度"], index: ["Index", "折射率"],
    wavelength: ["Wavelength", "波长"], cw: ["Continuous", "连续波"], pulse: ["Pulse", "脉冲"],
    mean: ["Envelope", "包络"], mesh: ["Grid pitch", "网格间距"],
    scope: ["Probe fields, 48 fs", "探针电场，近 48 fs"], hint: ["Drag A or B to move the cut", "拖动 A 或 B 改变采样截面"],
    power: ["Mean flux", "平均能流"], warming: ["Launching", "光场传播中"],
    help: ["Field notes", "实验说明"], save: ["Export", "导出"],
    csv: ["Probe traces", "探针时序"], json: ["Traces and parameters", "时序与参数"], png: ["Field image", "光场图像"],
    reset: ["Reset this device", "恢复当前器件的默认参数"], restart: ["Restart at 0 fs", "从 0 fs 重新发射"],
    play: ["Run", "运行"], pause: ["Pause", "暂停"], step: ["One Yee step", "前进一步"],
    rate: ["Change playback speed", "更改播放速度"], close: ["Close", "关闭"],
    signed: ["Signed electric field", "电场瞬时值"], probe: ["Move with arrow keys", "可用方向键移动"],
    error: ["Simulation stopped. Reload this page to retry.", "仿真已停止，请重新加载页面。"],
    inspect: ["Measured field as a function of time", "电场随时间的变化"],
    hold: ["Run to collect probe samples.", "请先运行仿真，记录探针数据。"],
    samples: ["samples since the last probe move, up to 16,384.", "条探针记录，最多保留最近 16,384 条。"]
  };
  const notes = [
    [
      ["Two apertures", "A Y junction feeds two openings into a wide slab. Increase the index on the upper arm and watch the fringe maxima shift. Choose Envelope to make the nodes easier to see."],
      ["Waveform", "The warm and cool bands show opposite signs of the out-of-plane electric field. The envelope is √(2⟨E²⟩), exponentially averaged over three carrier periods. Both displays use a nonlinear scale and clip at 1. The launch mode has unit peak field."],
      ["Two cuts", "Drag A or B, or use the arrow keys. The traces show the central fields over 48 fs on one shared vertical scale. The range updates with the strongest signal. Moving a cut clears the history for both probes."],
      ["Mean flux", "Each cut sums the signed Poynting flux over its vertical bar, averaged for about three cycles. The arrow indicates positive flow. Percentages use the full continuous launch mode as the reference, even during a pulse. A local reading can include reflections and radiation."],
      ["Time", "Continuous mode runs through an initial transient first. Restart launches from t = 0. Pulse mode sends one Gaussian packet. Its launch profile is matched at the carrier only. Changing the device, wavelength or mesh starts a new calculation."],
      ["Approximation", "The two-dimensional TMz solver uses a 0.68 Courant number with split-field PML. Core and background indices are 2.80 and 1.44 unless adjusted. The model omits vertical confinement, material dispersion and absorption. Compare grid pitches before interpreting a shift or a resonance."]
    ],
    [
      ["双孔径干涉", "Y 分支把光送到平板波导的两个入口。调高上臂折射率，观察亮纹如何移动。切到包络，更容易看清暗纹的位置。"],
      ["看光场", "暖色和冷色分别表示垂直纸面的电场为正和为负。包络取 √(2⟨E²⟩)，用三个光学周期作指数平均的时间常数。入射模式峰值为 1。两种显示都用非线性色标，幅度超过 1 时颜色饱和。"],
      ["移动探针", "拖动 A 或 B，也可以用方向键微调。下方曲线给出探针中心近 48 fs 的电场，两条曲线共用同一纵轴，量程随最强信号调整。移动探针会清空两路记录。"],
      ["平均能流", "沿竖线对坡印廷矢量的法向分量求和，再取约三个周期的平均。箭头标出正方向。分母固定为连续波入射模式的总功率，脉冲模式沿用同一基准。局部能流还可能包含反射光和辐射光。"],
      ["控制时间", "连续波先快速推进一段时间。点击回到起点可从零时刻重新发射。脉冲模式只发出一个高斯波包，入射模式按中心频率匹配。改变器件、波长或网格会重新计算。"],
      ["模型范围", "二维 TMz 有限差分仿真使用分裂场 PML，柯朗数为 0.68。芯层与背景折射率默认取 2.80 和 1.44。忽略垂直约束、材料色散及吸收。比较谐振位置时，请先检查网格细化的影响。"]
    ]
  ];
  const link = new URLSearchParams(location.search);
  const requested = link.get("device");
  let lang = link.has("lang") ? Number(link.get("lang") === "zh") : Number(navigator.language.startsWith("zh"));
  const t = key => labels[key][lang];
  let config = Lab.defaults(Object.hasOwn(Lab.devices, requested) ? requested : "fork");
  config.pulse = link.get("source") === "pulse";
  let mode = "signed", running = !reduced.matches;
  let worker, frame, grid, targetTime, busy = false, failed = false;
  let cursor = null, traceX = null, markers = "", generation = 0;
  let speed = 1, elapsed = 0, last = 0, steps = 0, pendingExport;
  const moves = new Map();
  function describe(el, text) {
    el.setAttribute("aria-label", text);
    el.title = text;
  }
  function transport() {
    const active = Boolean(running || targetTime);
    $("play").setAttribute("aria-pressed", active);
    describe($("play"), t(active ? "pause" : "play"));
    $("rate").textContent = speed + "×";
  }
  function timing() {
    const time = frame.tick * grid.dt;
    $("clock").textContent = time.toFixed(2) + " fs";
    $("dt").textContent = "Δt " + (grid.dt * 1000).toFixed(1) + " as";
    $("warming").hidden = targetTime <= time;
    if (targetTime > time) $("warming").querySelector("progress").value = time / targetTime;
  }
  function dial(parent, key, [lo, hi, step]) {
    const input = document.createElement("input");
    const format = key === "wavelength" || key === "gap" ? x => Math.round(x * 1000) + " nm"
      : key === "bias" ? x => x.toFixed(3)
      : key === "index" ? x => x.toFixed(2) : x => x.toFixed(2) + " µm";
    Object.assign(input, { type: "range", min: lo, max: hi, step, value: config[key], id: "set-" + key });
    const node = document.createElement("div");
    node.className = "dial";
    node.innerHTML = `<div class="dialrow"><label for="${input.id}">${t(key)}</label><output for="${input.id}"></output></div>`;
    node.append(input);
    parent.append(node);
    const read = () => {
      const x = +input.value;
      node.querySelector("output").textContent = format(x);
      input.setAttribute("aria-valuetext", format(x));
      input.style.setProperty("--v", 100 * (x - lo) / (hi - lo) + "%");
    };
    read();
    input.oninput = read;
    input.onchange = () => {
      config[key] = +input.value;
      restart(true);
    };
  }
  function controls() {
    for (const name of Object.keys(Lab.devices)) {
      $(name).setAttribute("aria-pressed", config.name === name);
      describe($(name), t(name));
    }
    $("name").textContent = t(config.name);
    $("mesh").value = config.dx;
    $("cw").setAttribute("aria-pressed", !config.pulse);
    $("pulse").setAttribute("aria-pressed", config.pulse);
    $("sourceDial").replaceChildren();
    dial($("sourceDial"), "wavelength", [1.4, 1.7, .001]);
    $("parameters").replaceChildren();
    for (const [key, limits] of Object.entries(Lab.devices[config.name])) dial($("parameters"), key, limits);
    select(mode);
    transport();
  }
  function localize() {
    document.documentElement.lang = lang ? "zh-CN" : "en";
    document.title = lang ? "Wavecut 片上光场仿真" : "Wavecut — Integrated optics";
    $("lang").textContent = lang ? "EN" : "中文";
    $("github").title = lang ? "在 GitHub 上查看源码与数值检验" : "Source and numerical checks on GitHub";
    for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
    for (const name of ["help","save","reset","restart","step","rate","signed"]) describe($(name), t(name));
    for (const btn of document.querySelectorAll(".close")) describe(btn, t("close"));
    describe($("trace"), t("inspect"));
    $("copy").innerHTML = notes[lang].map(([a,b]) => `<p><strong>${a}</strong>${b}</p>`).join("");
    const resources = document.createElement("p");
    const repo = document.createElement("a");
    repo.href = "https://github.com/luyan3/wavecut";
    repo.textContent = lang ? "源码与数值检验" : "Source and numerical checks";
    const discussion = document.createElement("a");
    discussion.href = repo.href + "/issues/1";
    discussion.textContent = lang ? "讨论脉冲积分窗口" : "Discuss pulse integration";
    resources.append(repo, " · ", discussion);
    $("copy").append(resources);
    controls();
    if (frame) refresh();
  }
  function refresh() {
    drawing.pixels(frame, mode);
    const signature = frame.probes.map(p => p.k).join(",") + ":" + lang;
    if (signature !== markers) {
      drawing.markers(frame.probes);
      frame.probes.forEach(({x,y}, id) => {
        const letter = id ? "B" : "A";
        describe($(letter.toLowerCase()), `${letter}  (${x.toFixed(3)}, ${y.toFixed(3)}) µm. ${t("probe")}`);
      });
      markers = signature;
    }
    drawing.scope(frame.records);
    readTrace();
    readPointer();
    timing();
  }
  function select(next) {
    mode = next;
    for (const id of ["signed","mean","index"]) $(id).setAttribute("aria-pressed", id === mode);
    drawing.legend(mode);
    if (frame) drawing.pixels(frame, mode);
  }
  function resize() {
    drawing.layout();
    markers = "";
    cursor = null;
    if (frame) refresh();
  }
  function ask(message) {
    busy = true;
    worker.ask(message);
  }
  function receive(data) {
    busy = false;
    if (data.request === "save") {
      download(data);
      return;
    }
    if (data.grid) {
      grid = data.grid;
      drawing.setup(grid, config);
    }
    frame = data;
    $("save").disabled = false;
    if (targetTime && frame.tick * grid.dt >= targetTime) {
      targetTime = 0; elapsed = 0;
      transport();
    }
    if (data.grid || !targetTime || !reduced.matches) refresh();
    else timing();
  }
  function restart(warm) {
    worker?.close();
    busy = failed = false;
    targetTime = warm && !config.pulse ? 240 : 0;
    elapsed = steps = 0;
    pendingExport = null;
    markers = "";
    cursor = null;
    moves.clear();
    grid = frame = null;
    $("clock").textContent = "0.00 fs";
    $("p0").textContent = $("p1").textContent = "—";
    $("status").textContent = "";
    $("save").disabled = true;
    transport();
    const token = ++generation;
    worker = createSolver(data => { if (token === generation) receive(data); }, () => {
      if (token !== generation) return;
      $("status").textContent = t("error");
      $("warming").hidden = true;
      failed = true;
      busy = false;
      $("save").disabled = true;
    });
    ask({ request: "init", config });
  }
  function pause() {
    running = false; targetTime = 0; elapsed = 0;
    if (frame) refresh();
    transport();
  }
  function animate(now) {
    requestAnimationFrame(animate);
    const delta = Math.min(100, now - (last || now));
    last = now;
    if (!grid || failed) return;
    if (running && !targetTime) elapsed = Math.min(3, elapsed + delta * speed * (config.pulse ? .022 : .006));
    if (busy) return;
    if (pendingExport) {
      ask({ request: "save" });
      return;
    }
    let count = steps;
    steps = 0;
    if (targetTime) {
      const budget = Math.max(6, Math.round(40 * (config.dx / .05) ** 2));
      count = Math.max(0, Math.min(budget, Math.ceil(targetTime / grid.dt) - frame.tick));
    } else if (running) {
      const n = Math.min(12, Math.floor(elapsed / grid.dt));
      count += n;
      elapsed -= n * grid.dt;
    }
    if (!count && !moves.size) return;
    const updates = Array.from(moves, ([id, p]) => [id, p.x, p.y]);
    moves.clear();
    ask({ request: "advance", count, moves: updates });
  }
  function saveBlob(data, suffix) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data);
    a.download = "wavecut-" + config.name + "." + suffix;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function download(record) {
    const columns = ["t_fs", "ez_A", "ez_B", "flux_A", "flux_B", "mean_A", "mean_B"];
    const rows = [];
    for (let i = 0; i < record.records.length; i += 7) rows.push(Array.from(record.records.slice(i, i+7)));
    if (pendingExport === "json") {
      const { records, request, ...metadata } = record;
      const data = { ...metadata, units: { length: "um", time: "fs", flux: "incident_CW_fraction" },
        columns, rows };
      saveBlob(new Blob([JSON.stringify(data)], { type: "application/json" }), "json");
    } else {
      const csv = [columns, ...rows].map(row => row.map(x => Number.isNaN(x) ? "" : x).join(",")).join("\r\n");
      saveBlob(new Blob([csv + "\r\n"], { type: "text/csv" }), "csv");
    }
    pendingExport = null;
  }
  function openExport() {
    if (!frame || failed) return;
    if (busy || moves.size) {
      requestAnimationFrame(openExport);
      return;
    }
    const any = frame.records.length > 0;
    $("downloadCSV").disabled = $("downloadJSON").disabled = !any;
    $("saveInfo").textContent = any ? Math.min(frame.samples,Lab.history) + " " + t("samples") : t("hold");
    $("export").showModal();
  }

  $("lang").onclick = () => { lang = 1 - lang; localize(); };
  $("help").onclick = () => {
    $("notes").showModal();
    $("notes").scrollTop = 0;
  };
  $("powerInfo").onclick = () => {
    $("notes").showModal();
    $("notes").scrollTop = $("copy").children[3].offsetTop - 15;
  };
  $("save").onclick = () => { pause(); openExport(); };
  for (const id of ["csv", "json"]) $("download"+id.toUpperCase()).onclick = () => {
    pendingExport = id; $("export").close();
  };
  $("downloadPNG").onclick = () => {
    const info = [t(config.name), mode === "signed" ? "Ez" : t(mode),
      Math.round(config.wavelength * 1000) + " nm", $("clock").textContent, "Δx " + (1000 * config.dx) + " nm"];
    drawing.snapshot(info.join("     ")).toBlob(blob => saveBlob(blob, "png"));
    $("export").close();
  };
  for (const id of ["signed", "mean", "index"]) $(id).onclick = () => select(id);
  for (const name of Object.keys(Lab.devices)) $(name).onclick = () => {
    if (config.name === name) return;
    const { dx, wavelength, pulse } = config;
    config = { ...Lab.defaults(name), dx, wavelength, pulse };
    controls(); restart(true);
  };
  $("reset").onclick = () => { config = Lab.defaults(config.name); controls(); restart(true); };
  $("mesh").onchange = () => { config.dx = +$("mesh").value; restart(true); };
  for (const id of ["pulse","cw"]) $(id).onclick = () => {
    config.pulse = id === "pulse";
    if (!reduced.matches) running = true;
    controls(); restart(true);
  };
  $("play").onclick = () => {
    if (running || targetTime) pause();
    else { running = true; transport(); }
  };
  $("step").onclick = () => { pause(); steps++; };
  $("restart").onclick = () => { running = !reduced.matches; transport(); restart(false); };
  $("rate").onclick = () => { speed = speed === 1 ? 4 : speed === 4 ? .25 : 1; transport(); };
  document.addEventListener("keydown", e => {
    if (e.code === "Space" && e.target === document.body) {
      e.preventDefault(); $("play").click();
    }
  });
  reduced.addEventListener("change", e => { if (e.matches) pause(); });

  const pointer = $("pointer");
  function readTrace() {
    if (!frame || traceX === null) { $("hint").textContent = t("hint"); return; }
    const r = frame.records;
    const i = r.length - 7 - 7 * Math.round((1 - traceX) * 48 / grid.dt);
    $("hint").textContent = i < 0 ? "—" :
      r[i].toFixed(2) + " fs     A " + r[i+1].toFixed(4) + "     B " + r[i+2].toFixed(4);
  }
  $("trace").onpointermove = e => { traceX = Math.min(1,e.offsetX / $("trace").clientWidth); readTrace(); };
  $("trace").onpointerleave = () => { traceX = null; readTrace(); };
  function readPointer() {
    if (!cursor || !frame) { pointer.textContent = ""; return; }
    const {x,y} = cursor;
    const k = (Math.round(y/grid.dx) + (grid.ny - 1)/2) * grid.nx + Math.round(x/grid.dx) + grid.pml;
    pointer.textContent = `${x.toFixed(2)}, ${y.toFixed(2)} µm   n ${Math.sqrt(grid.eps[k]).toFixed(2)}   Ez ${frame.field[k].toFixed(3)}`;
  }
  $("field").onpointermove = e => {
    cursor = drawing.xy(e.offsetX, e.offsetY);
    readPointer();
  };
  $("field").onpointerleave = () => { cursor = null; readPointer(); };
  for (const [id, el] of [$("a"), $("b")].entries()) {
    let start;
    el.onpointerdown = e => {
      if (!frame) return;
      el.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, probe: frame.probes[id] };
    };
    el.onpointermove = e => {
      if (!start || !frame) return;
      const shift = drawing.xy(e.clientX - start.x, e.clientY - start.y);
      moves.set(id, { x: start.probe.x + shift.x, y: start.probe.y + shift.y - Lab.H / 2 });
    };
    el.onlostpointercapture = () => { start = null; };
    el.onkeydown = e => {
      if (!e.key.startsWith("Arrow") || !frame) return;
      e.preventDefault();
      const p = moves.get(id) || frame.probes[id], d = grid.dx * (e.shiftKey ? 10 : 1);
      const x = p.x + d * ((e.key === "ArrowRight") - (e.key === "ArrowLeft"));
      const y = p.y + d * ((e.key === "ArrowUp") - (e.key === "ArrowDown"));
      moves.set(id, {x,y});
    };
  }
  localize();
  resize();
  new ResizeObserver(resize).observe($("area"));
  restart(true);
  requestAnimationFrame(animate);
})();
