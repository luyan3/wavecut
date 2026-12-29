function drawingTools(Lab) {
  "use strict";
  const $ = id => document.getElementById(id);
  const paper = $("paper"), field = $("field"), lines = $("lines");
  const probeButtons = [$("a"), $("b")];
  const color = ["#99dbff", "#ffc37d"];
  const wide = matchMedia("(max-width:820px), (max-aspect-ratio:11/10)");
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  let w = 0, h = 0, image, outline, grid, edge, config, tx, ix;
  const X = x => x * w / Lab.W;
  const Y = y => (.5 - y / Lab.H) * h;
  const xy = (x, y) => ({ x: x / w * Lab.W, y: (.5 - y / h) * Lab.H });
  function canvas(el, width, height) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const ctx = el.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.font = (w < 600 ? 10 : 13) + 'px "Trebuchet MS","Microsoft YaHei",sans-serif';
    ctx.textBaseline = "middle";
    return ctx;
  }
  function segment(c, x, y, a, b) {
    c.beginPath(); c.moveTo(x, y); c.lineTo(a, b); c.stroke();
  }
  function layout() {
    const area = $("area");
    w = wide.matches ? area.clientWidth : Math.min(area.clientWidth, area.clientHeight * Lab.W / Lab.H);
    h = w * Lab.H / Lab.W;
    paper.style.width = w + "px";
    paper.style.height = h + "px";
    if (grid) drawEdges();
  }

  // March across the 50% permittivity contour of the actual sampled material.
  // The displayed cross section therefore follows the solver discretization.
  function geometry() {
    const { eps, nx, ny, pml } = grid;
    const path = new Path2D();
    const high = config.name === "guide" ? config.index : Lab.core;
    const cutoff = (Lab.clad ** 2 + high ** 2) / 2;
    const cross = (a, b) => (a > cutoff) !== (b > cutoff);
    const fraction = (a, b) => (cutoff - a) / (b - a);
    for (let j = pml; j < ny - pml - 1; j++) {
      const y = ny - pml - j - 1;
      for (let i = pml; i < nx - pml - 1; i++) {
        const k = j * nx + i, x = i - pml;
        const a = eps[k], b = eps[k + 1], c = eps[k + nx + 1], d = eps[k + nx];
        let p = 0;
        if (cross(a, b)) { path.moveTo(x + fraction(a, b), y); p++; }
        if (cross(b, c)) {
          path[p ? "lineTo" : "moveTo"](x + 1, y - fraction(b, c));
          p++;
        }
        if (cross(c, d)) {
          path[p === 1 ? "lineTo" : "moveTo"](x + fraction(d, c), y - 1);
          p++;
        }
        if (cross(d, a)) path.lineTo(x, y - fraction(a, d));
      }
    }
    return path;
  }

  // Map grid nodes to pixel centers. Coordinates stay in physical units on resize.
  function setup(g, cfg) {
    grid = g; config = cfg;
    // Interpolate fields before applying the color map. Interpolating already
    // mapped colors would create gray fringes where a field crosses zero.
    field.width = w < 700 ? 768 : 1152;
    field.height = field.width * Lab.H / Lab.W;
    tx = new Float32Array(field.width);
    ix = new Uint32Array(field.width);
    for (let i = 0; i < field.width; i++) {
      const coord = g.pml + (i + .5) * Lab.W / (g.dx * field.width);
      ix[i] = Math.floor(coord);
      tx[i] = coord - ix[i];
    }
    image = field.getContext("2d").createImageData(field.width, field.height);
    edge = geometry();
    drawEdges();
  }
  function drawEdges() {
    outline = document.createElement("canvas");
    const c = canvas(outline, w, h);
    const zoom = w * grid.dx / Lab.W;
    c.save();
    c.scale(zoom, zoom);
    c.strokeStyle = "rgba(187,219,244,.72)";
    c.lineWidth = Math.max(.72, w / 1000) / zoom;
    c.stroke(edge);
    c.restore();
    const small = w < 660;
    const length = small ? 2 : 1;
    c.fillStyle = c.strokeStyle = "#cee0ef";
    c.lineWidth = 1;
    const barX = X(.7), barY = h * .16;
    c.textAlign = "center";
    c.fillText(length + " µm", barX + X(length) / 2, barY - 13);
    segment(c, barX, barY, barX + X(length), barY);
    for (const x of [barX, barX + X(length)]) segment(c, x, barY - 3, x, barY + 3);
    if (!small) {
      c.strokeStyle = "#d4e5ef88";
      for (let j = -25; j <= 25; j++) {
        const y = Y(j / 5);
        segment(c, w - (j === 0 ? 18 : j % 5 ? 3 : 9), y, w, y);
      }
      for (let i = 0; i < 96; i++) {
        const x = X(i / 5);
        segment(c, x, 0, x, i % 5 === 0 ? 8 : 3);
      }
    }

    // Launch plane and chip-specific drafting dimensions.
    const { top, launch } = grid;
    const sourceX = X(launch), sourceY = Y(top);
    c.fillStyle = "#f6faff";
    c.beginPath();
    c.moveTo(sourceX - 3, sourceY);
    c.lineTo(sourceX - 11, sourceY - 5);
    c.lineTo(sourceX - 11, sourceY + 5);
    c.fill();
    c.strokeStyle = "#e6f0f9";
    segment(c, sourceX, Y(top + .48), sourceX, Y(top - .48));

    function dimension(x0, y0, x1, y1, value, vertical = false) {
      const length = Math.hypot(x1 - x0, y1 - y0);
      c.save();
      c.translate(x0, y0);
      c.rotate(Math.atan2(y1 - y0, x1 - x0));
      c.strokeStyle = "#b2cee2";
      c.fillStyle = "#dde8f0";
      segment(c, 0, 0, length, 0);
      segment(c, 0, -5, 0, 5);
      segment(c, length, -5, length, 5);
      c.fillText(value, length / 2, vertical ? 12 : -12);
      c.restore();
    }
    const cx = Lab.W / 2;
    if (config.name === "fork") {
      const p = config.pitch / 2;
      const x = X(9.25);
      if (2 * X(p) > 56)
        dimension(x, Y(-p), x, Y(p), config.pitch.toFixed(2) + " µm");
      else {
        c.fillText(config.pitch.toFixed(2) + " µm", x, Y(-p - .95));
      }
    } else if (config.name === "pair" || config.name === "block") {
      const x = config.name === "block" ? 2.2 : cx - config.length / 2;
      const y = Y(config.name === "block" ? config.span / 2 + .6 : 1.28);
      dimension(X(x), y, X(x + config.length), y, config.length.toFixed(1) + " µm");
    } else if (config.name === "ring") {
      const r = config.radius / Math.SQRT2;
      if (w > 520) dimension(X(cx), Y(0), X(cx+r), Y(r), "R " + config.radius.toFixed(2));
    }
    if (config.name === "fork" && config.bias > 0) {
      const x = X(7.9), y = Y(config.pitch / 2 + .32);
      c.fillStyle = "#ffca87";
      c.fillRect(x, y, X(2.2), 2);
    }
  }

  // Piecewise-linear transfer with extra contrast for the weak diffracted field.
  const stops = [0, .02, .07, .15, .28, .55, 1];
  function lut(colors) {
    const table = new Uint8ClampedArray(4096 * 3);
    let part = 0;
    for (let k = 0; k < 4096; k++) {
      const t = k / 4095;
      if (t > stops[part + 1]) part++;
      const f = (t - stops[part]) / (stops[part + 1] - stops[part]);
      for (let v = 0; v < 3; v++)
        table[k * 3 + v] = colors[part][v] * (1-f) + colors[part+1][v] * f;
    }
    return table;
  }
  const base = [21,52,90];
  const warm = lut([base,[34,55,90],[142,85,81],[241,144,67],[255,191,99],[255,218,146],[255,241,195]]);
  const cold = lut([base,[20,58,100],[35,93,162],[65,148,233],[98,188,255],[153,215,255],[198,240,255]]);
  const light = lut([base,[27,61,105],[50,98,160],[113,171,219],[171,208,237],[213,231,243],[255,248,222]]);
  const maps = {
    signed: ["−1", "+1", "linear-gradient(90deg,#c6f0ff,#72beff 33%,#1b3963 50%,#ffac56 67%,#fff2c5)"],
    mean: ["0", "1", "linear-gradient(90deg,#24466b,#e0ecf7)"],
    index: ["1.44", "3.2", "linear-gradient(90deg,#24466b,#e6edf1)"]
  };
  function pixels(frame, mode) {
    const ctx = field.getContext("2d");
    const { nx, ny, pml, eps, dx } = grid;
    const pix = image.data;
    const u = mode === "mean" ? frame.level : frame.field;
    let k = 0;
    for (let j = 0; j < field.height; j++) {
      const v = ny-1-pml - (j+.5)*Lab.H/(dx*field.height);
      const row = Math.floor(v)*nx, fy = v - Math.floor(v);
      for (let i = 0; i < field.width; i++) {
        const t = row + ix[i], x = tx[i];
        const fill = clamp((eps[t] - Lab.clad ** 2) / (Lab.core ** 2 - Lab.clad ** 2), 0, 1);
        let red, green, blue;
        if (mode === "index") {
          const rr = eps[t + (x > .5 ? 1 : 0) + (fy > .5 ? nx : 0)];
          const shade = clamp((Math.sqrt(rr) - 1.44) / (3.2 - 1.44), 0, 1);
          red = 21 + 209 * shade; green = 52 + 185 * shade; blue = 90 + 151 * shade;
        } else {
          const lower = u[t] * (1-x) + u[t+1] * x;
          const upper = u[t+nx] * (1-x) + u[t+nx+1] * x;
          const val = lower * (1-fy) + upper * fy;
          const value = mode === "signed" ? val : Math.sqrt(2 * val);
          const table = mode === "mean" ? light : value < 0 ? cold : warm;
          const off = 3 * Math.min(4095, Math.round(Math.abs(value) * 4095));
          red = fill * 2 + table[off];
          green = fill * 7 + table[off + 1];
          blue = fill * 8 + table[off + 2];
        }
        pix[k++] = red; pix[k++] = green; pix[k++] = blue; pix[k++] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  function markers(probes) {
    const ctx = canvas(lines, w, h);
    ctx.drawImage(outline, 0, 0, w, h);
    const locations = [];
    probes.forEach(({ x, y, sign, half: halfLength }, id) => {
      const button = probeButtons[id];
      const xx = X(x), yy = Y(y), half = X(halfLength);
      let labelY = yy + (y < 0 ? 1 : -1) * (half + (w < 600 ? 15 : 19));
      if (labelY < 14) labelY = yy + half + 16;
      if (labelY > h - 14) labelY = yy - half - 16;
      let labelX = clamp(xx + 10, 14, w - 14);
      labelY = clamp(labelY, 14, h - 14);
      if (id && Math.abs(labelX - locations[0].x) < 32 && Math.abs(labelY - locations[0].y) < 32) {
        labelY = clamp(yy + (labelY > yy ? -1 : 1) * (half + 18), 14, h - 14);
        if (Math.abs(labelY - locations[0].y) < 32)
          labelX = locations[0].x + (locations[0].x < w / 2 ? 35 : -35);
      }
      locations.push({ x: labelX, y: labelY });
      button.style.left = labelX + "px"; button.style.top = labelY + "px";
      ctx.lineWidth = 1;
      ctx.strokeStyle = color[id];
      segment(ctx, xx, yy, xx, labelY);
      segment(ctx, xx, labelY, labelX, labelY);
      for (const stroke of ["#122f53",color[id]]) {
        ctx.lineWidth = stroke === color[id] ? 2 : 4;
        ctx.strokeStyle = stroke;
        segment(ctx, xx, yy - half, xx, yy + half);
        segment(ctx, xx - 4, yy - half, xx + 4, yy - half);
        segment(ctx, xx - 4, yy + half, xx + 4, yy + half);
      }
      ctx.lineWidth = 1.8;
      segment(ctx, xx, yy, xx + 9 * sign, yy);
      for (const dy of [-3,3]) segment(ctx, xx + 9 * sign, yy, xx + 5 * sign, yy + dy);
    });
  }

  function scope(records) {
    const el = $("trace"), width = el.clientWidth, height = el.clientHeight;
    const ctx = canvas(el, width, height);
    const count = records.length / 7;
    let peak = .25;
    for (let i = 0; i < count; i++)
      peak = Math.max(peak, Math.abs(records[i*7+1]), Math.abs(records[i*7+2]));
    const scale = 2 ** Math.ceil(Math.log2(peak));
    $("axis").textContent = "±" + scale;
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#27486b";
    for (let i = 0; i <= 8; i++) segment(ctx, width*i/8, 0, width*i/8, height);
    for (let id = 0; id < 2; id++) {
      const y = (.25 + .5 * id) * height;
      ctx.strokeStyle = "#36587a";
      segment(ctx, 0, y, width, y);
      const mean = count ? records[records.length - 2 + id] : NaN;
      $("p"+id).textContent = Number.isFinite(mean) ? (Math.abs(mean) < .00005 ? "0.00" : (100*mean).toFixed(2)) + "%" : "—";
      ctx.beginPath();
      for (let k = 0; k < count; k++) {
        const x = width * (1 - (count-1-k)*grid.dt/48);
        const v = records[k*7 + id + 1] / scale;
        ctx.lineTo(x, y - v * height * .214);
      }
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = color[id];
      ctx.stroke();
    }
  }
  function legend(mode) {
    const [a,b,gradient] = maps[mode];
    const [l,bar,r] = $("scale").children;
    l.textContent = a; r.textContent = b; bar.style.background = gradient;
  }
  function snapshot(info) {
    const out = document.createElement("canvas");
    out.width = 1920; out.height = 1080;
    const ctx = out.getContext("2d");
    ctx.drawImage(field, 0, 0, out.width, out.height);
    ctx.drawImage(lines, 0, 0, out.width, out.height);
    ctx.font = '22px "Trebuchet MS","Microsoft YaHei",sans-serif';
    ctx.fillStyle = "#15345ad9";
    ctx.fillRect(26, 1008, ctx.measureText(info).width + 34, 46);
    ctx.fillStyle = "#f4f7fb";
    ctx.fillText(info, 43, 1038);
    ctx.scale(out.width / w, out.height / h);
    probeButtons.forEach((el, id) => {
      const xx = parseFloat(el.style.left), yy = parseFloat(el.style.top);
      ctx.fillStyle = color[id];
      ctx.beginPath(); ctx.arc(xx, yy, 11, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = "#15345a"; ctx.textAlign = "center"; ctx.font = "bold 13px sans-serif";
      ctx.fillText(el.textContent, xx, yy + 4);
    });
    return out;
  }
  return { xy, layout, setup, pixels, markers, scope, legend, snapshot };
}
