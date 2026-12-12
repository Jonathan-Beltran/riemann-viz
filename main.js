/* The Riemann Hypothesis, visualized — D3 v7 */

// ---------- shared helpers ----------
const fmt = d3.format(",");
const fmt1 = d3.format(",.1f");
const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
const pow10 = k => "10" + String(k).split("").map(c => SUP[c]).join("");
const fmtTick = v => (v >= 1e6 ? +(v / 1e6).toFixed(1) + "M" : v >= 1e3 ? +(v / 1e3).toFixed(1) + "k" : String(v));
const fmtBig = v => {
  const k = Math.log10(v);
  if (Math.abs(k - Math.round(k)) < 1e-9 && Math.abs(k) >= 4) return pow10(Math.round(k));
  return fmt(Math.round(v));
};

const tooltip = d3.select("#tooltip");
function showTip(event, html) {
  tooltip.html(html).style("opacity", 1);
  const node = tooltip.node();
  const { innerWidth: W, innerHeight: H } = window;
  let x = event.clientX + 14, y = event.clientY + 14;
  if (x + node.offsetWidth > W - 8) x = event.clientX - node.offsetWidth - 14;
  if (y + node.offsetHeight > H - 8) y = event.clientY - node.offsetHeight - 14;
  tooltip.style("left", x + "px").style("top", y + "px");
}
const hideTip = () => tooltip.style("opacity", 0);
const row = (cls, label, value) =>
  `<div class="tt-row"><span class="tt-sw" style="background:var(--${cls})"></span>${label}<b>${value}</b></div>`;

function frame(sel, height, m = { top: 12, right: 64, bottom: 40, left: 56 }) {
  const el = d3.select(sel);
  el.selectAll("*").remove();
  const width = el.node().clientWidth;
  const svg = el.append("svg").attr("width", width).attr("height", height);
  const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
  return { svg, g, w: width - m.left - m.right, h: height - m.top - m.bottom, m };
}

function axisTitle(g, text, x, y, anchor = "middle", rotate = false) {
  g.append("text").attr("class", "axis-title")
    .attr("text-anchor", anchor)
    .attr("transform", rotate ? `translate(${y},${-x}) rotate(-90)` : `translate(${x},${y})`)
    .text(text);
}

// ---------- published prime dataset ----------
// primes.js contains a filtered copy of Prime Pages' first-million list.
// No prime-generation algorithm runs in the browser.
if (typeof PRIMES === 'undefined' || !Array.isArray(PRIMES)) {
  throw new Error('Published prime data is missing. Load primes.js before main.js.');
}
const primes = PRIMES;
const MAXN = 10_000_000;
const primeFlags = new Uint8Array(MAXN + 1);
for (const prime of primes) primeFlags[prime] = 1;
const isPrime = n => Number.isInteger(n) && n >= 2 && n <= MAXN && primeFlags[n] === 1;

// π(x) counts published prime values at or below x using binary search.
function piAt(xs) {
  return xs.map(x => {
    if (!Number.isFinite(x) || x > MAXN) throw new RangeError('Prime count is outside the published dataset range.');
    return d3.bisectRight(primes, Math.floor(x));
  });
}

// logarithmic integral li(x) via Ramanujan's series
function li(x) {
  const L = Math.log(x);
  let s = 0, f = 1, inner = 0;
  for (let n = 1; n < 120; n++) {
    f *= n;
    if (n % 2 === 1) inner += 1 / n;
    s += ((n - 1) % 2 ? -1 : 1) * Math.pow(L, n) / (f * Math.pow(2, n - 1)) * inner;
  }
  return 0.5772156649015329 + Math.log(L) + Math.sqrt(x) * s;
}

function factorize(n) {
  const factors = [];
  for (const prime of primes) {
    if (prime * prime > n) break;
    while (n % prime === 0) { factors.push(prime); n /= prime; }
  }
  if (n > 1) factors.push(n);
  return factors;
}

// ---------- 1. Ulam spiral ----------
// Numbers are written in a square spiral: 1 in the middle, then 2, 3, 4… winding outward.
// Drawn on a <canvas> (SVG would mean up to a million DOM nodes). Every square is painted once into an
// offscreen canvas; hovering only restores the area under the previous outline.
const gridInput = document.querySelector("#gridn");
const perInput = document.querySelector("#perSquare");
// "Numbers per square" choices. At 1 every square is one number (prime or not). Above 1, each square stands for a
// block of consecutive numbers along the spiral and is shaded by the share of that block that is prime.
const PER_SQUARE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const gridCanvas = d3.select("#grid").append("canvas").node();
const gctx = gridCanvas.getContext("2d");
const baseCanvas = document.createElement("canvas");
const bctx = baseCanvas.getContext("2d");
const grid = { N: 0, hover: null };
const SPIRAL_MAX_PX = 640;   // the spiral is square; cap its width so it fits on screen
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Slider is logarithmic (100 to 1,000,000); round to two significant figures so the numbers read cleanly.
function gridN() {
  const raw = Math.pow(10, +gridInput.value);
  const p = Math.pow(10, Math.floor(Math.log10(raw)) - 1);
  return Math.round(raw / p) * p;
}

// Walk the spiral one step at a time: right 1, up 1, left 2, down 2, right 3, up 3, …
// (y grows downward on screen). Cheaper than computing each position from scratch.
const SPIRAL_DIRS = [[1, 0], [0, -1], [-1, 0], [0, 1]];
let spiralBuf = null;
const pixelCanvas = document.createElement("canvas");   // one-pixel-per-square image, reused between draws

function layoutGrid() {
  const width = Math.min(document.querySelector("#grid").clientWidth, SPIRAL_MAX_PX);
  const N = gridN();
  const B = PER_SQUARE[+perInput.value];
  const U = Math.ceil(N / B);                     // number of squares
  const K = Math.ceil((Math.sqrt(U) - 1) / 2);   // outermost ring
  const side = 2 * K + 1;                         // squares per side
  const cell = width / side;
  const dpr = window.devicePixelRatio || 1;
  // Setting a canvas's width reallocates it even when the value is unchanged, so only do it on a real resize.
  const devPx = Math.round(width * dpr);
  for (const cv of [gridCanvas, baseCanvas]) if (cv.width !== devPx) cv.width = cv.height = devPx;
  gridCanvas.style.width = gridCanvas.style.height = width + "px";

  // Which square (1..U) sits at each spot (0 = empty); used for drawing and for hover. With 1 number per square,
  // square k is simply the number k. One buffer sized for the largest spiral is reused between redraws.
  if (!spiralBuf || spiralBuf.length < side * side) spiralBuf = new Int32Array(side * side);
  const at = spiralBuf.subarray(0, side * side);
  at.fill(0);
  let x = 0, y = 0, dir = 0, run = 1, left = 1, turns = 0;
  for (let k = 1; k <= U; k++) {
    at[(y + K) * side + (x + K)] = k;
    x += SPIRAL_DIRS[dir][0]; y += SPIRAL_DIRS[dir][1];
    if (--left === 0) {                       // end of a straight run: turn, and every 2 turns the run gets longer
      dir = (dir + 1) % 4;
      if (++turns % 2 === 0) run++;
      left = run;
    }
  }

  // Count primes overall and, when squares hold blocks, per square.
  let primeCount = 0;
  const counts = B > 1 ? new Uint16Array(U + 1) : null;
  for (let n = 2; n <= N; n++) if (isPrime(n)) { primeCount++; if (counts) counts[Math.ceil(n / B)]++; }
  const blockSize = k => Math.min(B, N - (k - 1) * B);
  // Shade range = 2nd to 98th percentile of the squares' prime shares. Using the full range would let the
  // first square (1 to B, unusually rich in primes) wash every other square into the same shade.
  let lo = 0, hi = 1;
  if (counts) {
    const fr = Float64Array.from({ length: U }, (_, i) => counts[i + 1] / blockSize(i + 1)).sort();
    lo = d3.quantileSorted(fr, 0.02); hi = d3.quantileSorted(fr, 0.98);
    if (hi - lo < 1e-9) { lo = 0; hi = Math.max(fr[fr.length - 1], 1e-9); }
  }
  Object.assign(grid, { N, B, U, K, side, cell, width, dpr, at, counts, blockSize, lo, hi, hover: null, outline: null });

  d3.select("#gridn-out").text(fmt(N));
  d3.select("#per-out").text(fmt(B));
  d3.select("#grid-readout").html(
    `<b>${fmt(primeCount)}</b> of the numbers from 1 to ${fmt(N)} are prime (<b>${d3.format(".1%")(primeCount / N)}</b>).`);
  d3.select("#legend-numbers").attr("hidden", B > 1 ? "" : null);
  d3.select("#legend-density").attr("hidden", B > 1 ? null : "");
  if (B > 1) drawDensityKey();
}

// Sequential blue ramp from faint (few primes) to strong (many); light/dark steps come from CSS.
// Pre-computed into 64 bins so no color math happens per square.
function densityColors() {
  const interp = d3.interpolateRgbBasis([0, 1, 2, 3, 4].map(i => cssVar(`--seq-${i}`)));
  return d3.range(64).map(i => interp(i / 63));
}
const densityBin = k => {
  const t = (grid.counts[k] / grid.blockSize(k) - grid.lo) / (grid.hi - grid.lo);
  return Math.round(Math.max(0, Math.min(1, t)) * 63);
};

function drawDensityKey() {
  const svg = d3.select("#density-key");
  svg.selectAll("*").remove();
  const colors = densityColors();
  const x = d3.scaleLinear().domain([grid.lo, grid.hi]).range([20, 216]);   // inset so the ≤ / ≥ end labels fit
  const grad = svg.append("defs").append("linearGradient").attr("id", "density-grad");
  colors.forEach((c, i) => grad.append("stop").attr("offset", i / 63).attr("stop-color", c));
  svg.append("rect").attr("x", 20).attr("y", 2).attr("width", 196).attr("height", 10).attr("rx", 2).attr("fill", "url(#density-grad)");
  // Squares outside the range take the end color, so the end labels read "≤" and "≥" (no "≤" when the low end is 0%).
  const pct = d3.format(grid.hi - grid.lo < 0.1 ? ".1%" : ".0%");
  svg.append("g").attr("class", "axis").attr("transform", "translate(0,12)")
    .call(d3.axisBottom(x).tickValues([grid.lo, (grid.lo + grid.hi) / 2, grid.hi]).tickSize(3)
      .tickFormat((v, i) => (i === 0 && grid.lo > 0 ? "≤" : i === 2 ? "≥" : "") + pct(v)))
    .call(g => g.select(".domain").remove());
}

function renderGridBase() {
  const { N, side, cell, width, dpr, at } = grid;
  const c = { prime: cssVar("--series-1"), composite: cssVar("--neutral-fill"), axis: cssVar("--axis"), muted: cssVar("--text-muted") };
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);

  if (grid.B > 1) {   // shaded view: each square colored by the share of its block that is prime
    const colors = densityColors();
    if (cell < 4) {
      const img = new ImageData(side, side);
      const px = new Uint32Array(img.data.buffer);
      const packed = colors.map(hex => { const q = d3.rgb(hex); return (255 << 24) | (q.b << 16) | (q.g << 8) | q.r; });
      for (let i = 0; i < at.length; i++) if (at[i]) px[i] = packed[densityBin(at[i])];
      if (pixelCanvas.width !== side) pixelCanvas.width = pixelCanvas.height = side;
      pixelCanvas.getContext("2d").putImageData(img, 0, 0);
      bctx.imageSmoothingEnabled = false;
      bctx.drawImage(pixelCanvas, 0, 0, baseCanvas.width, baseCanvas.height);
      return;
    }
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const gap = cell < 10 ? 0.5 : 1, r = Math.min(4, cell * 0.2), s = cell - 2 * gap;
    const paths = colors.map(() => new Path2D());   // one path per shade: at most 64 fill() calls
    for (let i = 0; i < at.length; i++) {
      if (at[i]) paths[densityBin(at[i])].roundRect((i % side) * cell + gap, Math.floor(i / side) * cell + gap, s, s, r);
    }
    paths.forEach((p, b) => { bctx.fillStyle = colors[b]; bctx.fill(p); });
    return;
  }

  if (cell < 4) {
    // Small squares: write one pixel per square into an image, then scale it up with no smoothing.
    const img = new ImageData(side, side);
    const px = new Uint32Array(img.data.buffer);   // one 32-bit write per square
    const pack = hex => { const q = d3.rgb(hex); return (255 << 24) | (q.b << 16) | (q.g << 8) | q.r; };  // little-endian RGBA
    const P = pack(c.prime), C = pack(c.composite);
    for (let i = 0; i < at.length; i++) {
      const n = at[i];
      if (n) px[i] = n > 1 && isPrime(n) ? P : C;
    }
    if (pixelCanvas.width !== side) pixelCanvas.width = pixelCanvas.height = side;
    pixelCanvas.getContext("2d").putImageData(img, 0, 0);
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(pixelCanvas, 0, 0, baseCanvas.width, baseCanvas.height);
    return;
  }

  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const gap = cell < 10 ? 0.5 : 1;          // half of the 2px (or 1px) surface gap on each side
  const r = Math.min(4, cell * 0.2);
  const s = cell - 2 * gap;
  const labels = cell >= 10 + String(N).length * 5;
  // Batch the squares into one path per color: two fill() calls instead of one per square.
  const primes = new Path2D(), comps = new Path2D();
  for (let i = 0; i < at.length; i++) {
    const n = at[i];
    if (n < 2) continue;   // 0 = empty; 1 gets its own outline below
    (isPrime(n) ? primes : comps).roundRect((i % side) * cell + gap, Math.floor(i / side) * cell + gap, s, s, r);
  }
  bctx.fillStyle = c.composite; bctx.fill(comps);
  bctx.fillStyle = c.prime; bctx.fill(primes);
  const one = at.indexOf(1);
  bctx.beginPath();
  bctx.roundRect((one % side) * cell + gap, Math.floor(one / side) * cell + gap, s, s, r);
  bctx.strokeStyle = c.axis; bctx.lineWidth = 1; bctx.stroke();

  if (!labels) return;
  const family = getComputedStyle(document.body).fontFamily;
  bctx.textAlign = "center";
  bctx.textBaseline = "middle";
  // Two passes (composites, then primes) so the font and color are set twice, not once per square.
  for (const prime of [false, true]) {
    bctx.fillStyle = prime ? "#fff" : c.muted;
    bctx.font = `${prime ? 600 : 400} 10px ${family}`;
    for (let i = 0; i < at.length; i++) {
      const n = at[i];
      if (!n || isPrime(n) !== prime) continue;
      bctx.fillText(n, (i % side) * cell + cell / 2, Math.floor(i / side) * cell + cell / 2 + 0.5);
    }
  }
}

// full = true copies the whole offscreen spiral; otherwise only the area under the previous outline is restored.
function paintGrid(full = true) {
  const { cell, dpr, hover, side } = grid;
  gctx.setTransform(1, 0, 0, 1, 0, 0);
  const last = grid.outline;
  if (full || !last) {
    gctx.clearRect(0, 0, gridCanvas.width, gridCanvas.height);
    gctx.drawImage(baseCanvas, 0, 0);
  } else {
    gctx.clearRect(last.x, last.y, last.w, last.h);
    gctx.drawImage(baseCanvas, last.x, last.y, last.w, last.h, last.x, last.y, last.w, last.h);
  }
  grid.outline = null;
  if (hover == null) return;
  gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Outline the hovered square; on tiny squares draw a ring at least 8px wide so it stays visible.
  const x = (hover % side) * cell, y = Math.floor(hover / side) * cell;
  const size = Math.max(cell, 8), off = (size - cell) / 2;
  gctx.beginPath();
  gctx.roundRect(x - off + 1, y - off + 1, size - 2, size - 2, Math.min(4, size * 0.2));
  gctx.strokeStyle = cssVar("--text-primary"); gctx.lineWidth = 2; gctx.stroke();
  const x0 = Math.max(0, Math.floor((x - off - 2) * dpr)), y0 = Math.max(0, Math.floor((y - off - 2) * dpr));
  grid.outline = {
    x: x0, y: y0,
    w: Math.min(gridCanvas.width - x0, Math.ceil((size + 4) * dpr) + 1),
    h: Math.min(gridCanvas.height - y0, Math.ceil((size + 4) * dpr) + 1),
  };
}

function drawGrid() { layoutGrid(); renderGridBase(); paintGrid(); }

// Coalesce slider input to one redraw per animation frame
let gridRaf = 0;
for (const input of [gridInput, perInput]) input.addEventListener("input", () => {
  cancelAnimationFrame(gridRaf);
  gridRaf = requestAnimationFrame(drawGrid);
});

gridCanvas.addEventListener("mousemove", event => {
  const { side, cell, at } = grid;
  const col = Math.floor(event.offsetX / cell), row = Math.floor(event.offsetY / cell);
  const i = row * side + col;
  const n = col >= 0 && col < side && row >= 0 && row < side ? at[i] : 0;
  if (!n) { if (grid.hover != null) { grid.hover = null; paintGrid(false); } hideTip(); return; }
  if (i !== grid.hover) { grid.hover = i; paintGrid(false); }
  if (grid.B > 1) {
    const from = (n - 1) * grid.B + 1, size = grid.blockSize(n), to = from + size - 1, k = grid.counts[n];
    showTip(event, `<div class="tt-title">${fmt(from)} to ${fmt(to)}</div>` +
      `<b>${fmt(k)}</b> of these ${fmt(size)} numbers ${k === 1 ? "is" : "are"} prime (${d3.format(".1%")(k / size)}).`);
    return;
  }
  let body;
  if (n === 1) body = "The spiral starts here. 1 is neither prime nor composite.";
  else if (isPrime(n)) body = `<b>${fmt(n)} is prime.</b> Only 1 × ${fmt(n)}.`;
  else body = `${fmt(n)} = ${factorize(n).map(fmt).join(" × ")}`;
  showTip(event, `<div class="tt-title">${fmt(n)}</div>${body}`);
});
gridCanvas.addEventListener("mouseleave", () => { grid.hover = null; paintGrid(false); hideTip(); });
// Canvas colors don't follow CSS automatically, so repaint when the OS theme flips
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawGrid);

// ---------- 2. counting staircase ----------
const xmaxInput = document.querySelector("#xmax");
function drawCount() {
  const xmax = Math.round(Math.pow(10, +xmaxInput.value));
  d3.select("#xmax-out").text(fmt(xmax));

  const { g, w, h } = frame("#count", 380, { top: 12, right: 92, bottom: 40, left: 64 });
  const S = Math.min(1200, xmax - 1);
  const xs = Array.from(new Set(d3.range(S + 1).map(i => Math.floor(2 + (xmax - 2) * i / S))));
  const pis = piAt(xs);
  const data = xs.map((x, i) => ({ x, pi: pis[i], li: li(x) }));

  const x = d3.scaleLinear().domain([0, xmax]).range([0, w]);
  const y = d3.scaleLinear().domain([0, d3.max(data, d => Math.max(d.pi, d.li)) * 1.05]).range([h, 0]).nice();

  g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(5).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(6).tickFormat(fmtTick));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickFormat(fmtTick));
  axisTitle(g, "x (count primes up to here)", w / 2, h + 34);
  axisTitle(g, "how many primes", -h / 2, -48, "middle", true);

  const line = key => d3.line().x(d => x(d.x)).y(d => y(d[key]));
  g.append("path").datum(data).attr("class", "l-s3").attr("d", line("li"));
  g.append("path").datum(data).attr("class", "l-s1").attr("d", line("pi").curve(d3.curveStepAfter));

  // direct labels at the right edge, nudged apart
  const last = data[data.length - 1];
  const labels = [
    { t: "Li(x)", v: last.li }, { t: "π(x)", v: last.pi },
  ].map(d => ({ ...d, y: y(d.v) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 14) labels[i].y = labels[i - 1].y + 14;
  g.selectAll(".direct-label").data(labels).join("text").attr("class", "direct-label")
    .attr("x", w + 8).attr("y", d => d.y).attr("dy", "0.35em").text(d => d.t);

  // crosshair
  const cross = g.append("line").attr("class", "cross-v").attr("y1", 0).attr("y2", h).style("opacity", 0);
  const dots = g.selectAll(".hover-dot").data(["series-1", "series-3"]).join("circle")
    .attr("class", "hover-dot").attr("r", 4.5).style("fill", c => `var(--${c})`).style("opacity", 0);
  const bis = d3.bisector(d => d.x).center;
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
    .on("mousemove", event => {
      const d = data[bis(data, x.invert(d3.pointer(event)[0]))];
      cross.attr("x1", x(d.x)).attr("x2", x(d.x)).style("opacity", 1);
      dots.attr("cx", x(d.x)).attr("cy", (c, i) => y([d.pi, d.li][i])).style("opacity", 1);
      showTip(event, `<div class="tt-title">Up to ${fmt(d.x)}</div>` +
        row("series-1", "Actual primes", fmt(d.pi)) +
        row("series-3", "Li(x)", fmt(Math.round(d.li))));
    })
    .on("mouseleave", () => { cross.style("opacity", 0); dots.style("opacity", 0); hideTip(); });
}
xmaxInput.addEventListener("input", drawCount);

function buildTable() {
  const xs = d3.range(1, 8).map(k => Math.pow(10, k));
  const pis = piAt(xs);
  const pct = (a, b) => (a > b ? "+" : "") + d3.format(".2f")((a - b) / b * 100) + "%";
  const t = d3.select("#count-table");
  t.append("thead").append("tr").selectAll("th")
    .data(["x", "Actual π(x)", "Li(x)", "off by"]).join("th").text(d => d);
  t.append("tbody").selectAll("tr").data(xs).join("tr").selectAll("td")
    .data((x, i) => {
      const l = li(x), p = pis[i];
      return [fmt(x), fmt(p), fmt(Math.round(l)), pct(l, p)];
    }).join("td").text(d => d);
}

// ---------- 3. error band ----------
let errorData;
function drawError() {
  if (!errorData) {
    const xs = Array.from(new Set(d3.range(900).map(i => Math.floor(Math.pow(10, 2 + 5 * i / 899)))));
    const pis = piAt(xs);
    errorData = xs.map((x, i) => ({
      x, err: pis[i] - li(x),
      bound: x >= 2657 ? Math.sqrt(x) * Math.log(x) / (8 * Math.PI) : null,
    }));
  }
  const data = errorData;
  const { g, w, h } = frame("#error", 340, { top: 12, right: 92, bottom: 40, left: 64 });
  const x = d3.scaleLog().domain([100, MAXN]).range([0, w]);
  const ymax = d3.max(data, d => d.bound || Math.abs(d.err)) * 1.08;
  const y = d3.scaleLinear().domain([-ymax, ymax]).range([h, 0]).nice();

  g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(6).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`)
    .call(d3.axisBottom(x).ticks(6).tickFormat(v => (Number.isInteger(Math.log10(v)) ? fmtBig(v) : "")));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6).tickFormat(v => (v < 0 ? "−" : "") + fmtTick(Math.abs(v))));
  g.append("line").attr("class", "zero-line").attr("x1", 0).attr("x2", w).attr("y1", y(0)).attr("y2", y(0));
  axisTitle(g, "x (log scale: each tick is 10× bigger)", w / 2, h + 34);
  axisTitle(g, "actual − estimate", -h / 2, -48, "middle", true);

  const bd = data.filter(d => d.bound);
  g.append("path").datum(bd).attr("class", "band-area")
    .attr("d", d3.area().x(d => x(d.x)).y0(d => y(-d.bound)).y1(d => y(d.bound)));
  ["bound", "neg"].forEach(k => g.append("path").datum(bd).attr("class", "band-edge")
    .attr("d", d3.line().x(d => x(d.x)).y(d => y(k === "bound" ? d.bound : -d.bound))));
  g.append("path").datum(data).attr("class", "l-s1").attr("d", d3.line().x(d => x(d.x)).y(d => y(d.err)));

  const last = bd[bd.length - 1];
  g.append("text").attr("class", "direct-label").attr("x", w + 8).attr("y", y(last.bound)).attr("dy", "0.35em").text("safe zone");
  g.append("text").attr("class", "direct-label").attr("x", w + 8).attr("y", y(data[data.length - 1].err)).attr("dy", "0.35em").text("error");

  const cross = g.append("line").attr("class", "cross-v").attr("y1", 0).attr("y2", h).style("opacity", 0);
  const dot = g.append("circle").attr("class", "hover-dot").attr("r", 4.5).style("fill", "var(--series-1)").style("opacity", 0);
  const bis = d3.bisector(d => d.x).center;
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
    .on("mousemove", event => {
      const d = data[bis(data, x.invert(d3.pointer(event)[0]))];
      cross.attr("x1", x(d.x)).attr("x2", x(d.x)).style("opacity", 1);
      dot.attr("cx", x(d.x)).attr("cy", y(d.err)).style("opacity", 1);
      showTip(event, `<div class="tt-title">Up to ${fmt(d.x)}</div>` +
        row("series-1", "Error", fmt1(d.err)) +
        (d.bound ? row("text-muted", "Safe zone ±", fmt1(d.bound)) : "") +
        `<div class="tt-row">Error is ${d3.format(".3f")(Math.abs(d.err) / d.x * 100)}% of x</div>`);
    })
    .on("mouseleave", () => { cross.style("opacity", 0); dot.style("opacity", 0); hideTip(); });
}

// ---------- 4. zeta: complex plane + Z(t) ----------
function drawZeta() {
  const H = 520, TMAX = 80;
  const zeros = ZETA_ZEROS.filter(t => t <= TMAX);
  const m = { top: 10, right: 16, bottom: 40, left: 44 };

  // left: complex plane
  const P = frame("#plane", H, m);
  const x = d3.scaleLinear().domain([-9, 2.5]).range([0, P.w]);
  const y = d3.scaleLinear().domain([-4, TMAX]).range([P.h, 0]);
  P.g.append("rect").attr("class", "strip-rect").attr("x", x(0)).attr("width", x(1) - x(0)).attr("y", 0).attr("height", P.h);
  P.g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(8).tickSize(-P.w).tickFormat(""));
  P.g.append("g").attr("class", "axis").attr("transform", `translate(0,${P.h})`).call(d3.axisBottom(x).ticks(8));
  P.g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(8));
  P.g.append("line").attr("class", "zero-line").attr("x1", 0).attr("x2", P.w).attr("y1", y(0)).attr("y2", y(0));
  P.g.append("line").attr("class", "zero-line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", 0).attr("y2", P.h);
  P.g.append("line").attr("class", "crit-line").attr("x1", x(0.5)).attr("x2", x(0.5)).attr("y1", 0).attr("y2", P.h);
  axisTitle(P.g, "real part", P.w / 2, P.h + 34);
  axisTitle(P.g, "height (imaginary part)", -P.h / 2, -34, "middle", true);
  P.g.append("text").attr("class", "direct-label").attr("x", x(0.5)).attr("y", 12).attr("text-anchor", "end").attr("dx", -8).text("line at ½");

  // pole at s = 1
  const px = x(1), py = y(0);
  P.g.append("path").attr("class", "pole").attr("d", `M${px - 5},${py - 5}L${px + 5},${py + 5}M${px - 5},${py + 5}L${px + 5},${py - 5}`);
  P.g.append("text").attr("class", "axis-title").attr("x", px + 8).attr("y", py - 6).text("ζ → ∞");

  P.g.selectAll(".trivial-dot").data([-2, -4, -6, -8]).join("circle").attr("class", "trivial-dot")
    .attr("cx", d => x(d)).attr("cy", y(0)).attr("r", 5)
    .on("mousemove", (e, d) => showTip(e, `<div class="tt-title">Trivial zero at ${d}</div>These come from a simple formula and are well understood. Nobody worries about them.`))
    .on("mouseleave", hideTip);

  const zdots = P.g.selectAll(".zero-dot").data(zeros).join("circle").attr("class", "zero-dot")
    .attr("cx", x(0.5)).attr("cy", d => y(d)).attr("r", 5);

  // right: Z(t) along the critical line
  const Q = frame("#zline", H, m);
  const zx = d3.scaleLinear().domain(d3.extent(Z_CURVE, d => d[1])).nice().range([0, Q.w]);
  Q.g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(8).tickSize(-Q.w).tickFormat(""));
  Q.g.append("g").attr("class", "axis").attr("transform", `translate(0,${Q.h})`).call(d3.axisBottom(zx).ticks(6));
  Q.g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(8));
  Q.g.append("line").attr("class", "crit-line").attr("x1", zx(0)).attr("x2", zx(0)).attr("y1", 0).attr("y2", Q.h);
  axisTitle(Q.g, "value of ζ (rotated to be a real number)", Q.w / 2, Q.h + 34);
  Q.g.append("path").datum(Z_CURVE).attr("class", "l-s1")
    .attr("d", d3.line().x(d => zx(d[1])).y(d => y(d[0])));
  const qdots = Q.g.selectAll(".zero-dot").data(zeros).join("circle").attr("class", "zero-dot")
    .attr("cx", zx(0)).attr("cy", d => y(d)).attr("r", 4);

  // linked hover
  const hP = P.g.append("line").attr("class", "cross-h").attr("x1", 0).attr("x2", P.w).style("opacity", 0);
  const hQ = Q.g.append("line").attr("class", "cross-h").attr("x1", 0).attr("x2", Q.w).style("opacity", 0);
  const nearest = t => zeros.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  const bis = d3.bisector(d => d[0]).center;
  function move(event, g) {
    const t = Math.max(0, Math.min(TMAX, y.invert(d3.pointer(event, g.node())[1])));
    const z = nearest(t);
    const snap = Math.abs(y(z) - y(t)) < 8;
    const tt = snap ? z : t;
    hP.attr("y1", y(tt)).attr("y2", y(tt)).style("opacity", 1);
    hQ.attr("y1", y(tt)).attr("y2", y(tt)).style("opacity", 1);
    zdots.attr("r", d => (snap && d === z ? 8 : 5));
    qdots.attr("r", d => (snap && d === z ? 7 : 4));
    const Zv = Z_CURVE[bis(Z_CURVE, tt)][1];
    const idx = ZETA_ZEROS.indexOf(z) + 1;
    showTip(event, snap
      ? `<div class="tt-title">Zero #${idx}</div>s = ½ + ${d3.format(".4f")(z)}<i>i</i><br>ζ(s) = 0, exactly on the line.`
      : `<div class="tt-title">Height ${d3.format(".2f")(t)}</div>ζ along the line ≈ ${d3.format(".3f")(Zv)}<br>Nearest zero: #${idx} at ${d3.format(".2f")(z)}`);
  }
  function leave() { hP.style("opacity", 0); hQ.style("opacity", 0); zdots.attr("r", 5); qdots.attr("r", 4); hideTip(); }
  [P, Q].forEach(F => F.g.insert("rect", ".zero-dot").attr("width", F.w).attr("height", F.h).attr("fill", "transparent")
    .on("mousemove", e => move(e, F.g)).on("mouseleave", leave));
  [zdots, qdots].forEach(s => s.on("mousemove", e => move(e, s === zdots ? P.g : Q.g)).on("mouseleave", leave));
}

// ---------- 5. music of the primes ----------
const XM = [2, 60];
const musicXs = d3.range(0, 1001).map(i => XM[0] + (XM[1] - XM[0]) * i / 1000);
// Chebyshev ψ(x): add ln p at every prime power p^k ≤ x
const psiSteps = (() => {
  const steps = [];
  for (const prime of primes) {
    if (prime > XM[1]) break;
    for (let power = prime; power <= XM[1]; power *= prime) {
      steps.push({ x: power, jump: Math.log(prime), prime: power === prime, base: prime });
    }
  }
  steps.sort((a, b) => a.x - b.x);
  let s = 0;
  const pts = [{ x: XM[0] - 1e-9, y: 0 }];
  steps.forEach(st => { s += st.jump; pts.push({ x: st.x, y: s, n: st.x, prime: st.prime, base: st.base, jump: st.jump }); });
  pts.push({ x: XM[1], y: s });
  return pts;
})();
const wave = (gamma, xv) => {
  const L = Math.log(xv);
  return -2 * Math.sqrt(xv) * (0.5 * Math.cos(gamma * L) + gamma * Math.sin(gamma * L)) / (0.25 + gamma * gamma);
};
const smooth = xv => xv - Math.log(2 * Math.PI) - 0.5 * Math.log(1 - 1 / (xv * xv));

const nInput = document.querySelector("#nzeros");
let musicScales;
function drawMusicFrame() {
  const { g, w, h } = frame("#music", 360, { top: 12, right: 24, bottom: 40, left: 48 });
  const x = d3.scaleLinear().domain(XM).range([0, w]);
  const y = d3.scaleLinear().domain([-2, 66]).range([h, 0]);
  musicScales = { g, x, y, w, h };
  g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(6).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(12));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6));
  axisTitle(g, "x", w / 2, h + 34);
  axisTitle(g, "weighted prime count", -h / 2, -36, "middle", true);
  g.append("path").datum(psiSteps).attr("class", "l-ink")
    .attr("d", d3.line().x(d => x(d.x)).y(d => y(d.y)).curve(d3.curveStepAfter));
  g.append("path").attr("class", "l-s1 approx");

  const cross = g.append("line").attr("class", "cross-v").attr("y1", 0).attr("y2", h).style("opacity", 0);
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
    .on("mousemove", event => {
      const xv = Math.max(XM[0], Math.min(XM[1], x.invert(d3.pointer(event)[0])));
      const N = +nInput.value;
      let a = smooth(xv);
      for (let k = 0; k < N; k++) a += wave(ZETA_ZEROS[k], xv);
      const actual = psiSteps.filter(p => p.x <= xv).pop().y;
      const n = Math.round(xv);
      const st = psiSteps.find(p => p.n === n);
      let stepNote = "";
      if (st) {
        const jump = d3.format(".2f")(st.jump);
        const k = Math.round(Math.log(n) / Math.log(st.base));
        stepNote = st.prime
          ? `<div class="tt-row">${n} is prime: the staircase steps up by ln(${n}) ≈ ${jump} here.</div>`
          : `<div class="tt-row">${n} = ${st.base}<sup>${k}</sup> is a power of the prime ${st.base}: the staircase steps up by ln(${st.base}) ≈ ${jump} here.</div>`;
      }
      cross.attr("x1", x(xv)).attr("x2", x(xv)).style("opacity", 1);
      showTip(event, `<div class="tt-title">x = ${d3.format(".1f")(xv)}</div>` +
        row("text-primary", "Weighted staircase", d3.format(".2f")(actual)) +
        row("series-1", `Rebuilt from ${N} zeros`, d3.format(".2f")(a)) +
        stepNote);
    })
    .on("mouseleave", () => { cross.style("opacity", 0); hideTip(); });
  updateMusic();
}
function updateMusic() {
  const N = +nInput.value;
  d3.select("#nzeros-out").text(N);
  const { g, x, y } = musicScales;
  const pts = musicXs.map(xv => {
    let a = smooth(xv);
    for (let k = 0; k < N; k++) a += wave(ZETA_ZEROS[k], xv);
    return [xv, a];
  });
  g.select(".approx").datum(pts).attr("d", d3.line().x(d => x(d[0])).y(d => y(Math.max(-4, Math.min(70, d[1])))));
}
nInput.addEventListener("input", updateMusic);

let playTimer = null;
const playBtn = document.querySelector("#play");
playBtn.addEventListener("click", () => {
  if (playTimer) { playTimer.stop(); playTimer = null; playBtn.textContent = "▶ Play"; return; }
  if (+nInput.value >= 300) nInput.value = 0;
  playBtn.textContent = "❚❚ Pause";
  const start = +nInput.value, t0 = performance.now();
  playTimer = d3.timer(() => {
    // ease: slow at first (each early wave is dramatic), faster later
    const el = (performance.now() - t0) / 1000;
    const n = Math.min(300, Math.round(start + Math.pow(el * 4.2, 1.6)));
    nInput.value = n;
    updateMusic();
    if (n >= 300) { playTimer.stop(); playTimer = null; playBtn.textContent = "▶ Play"; }
  });
});

function drawWaves() {
  const { g, w, h } = frame("#waves", 200, { top: 10, right: 24, bottom: 36, left: 48 });
  const x = d3.scaleLinear().domain(XM).range([0, w]);
  const series = [0, 1, 2].map(k => musicXs.map(xv => [xv, wave(ZETA_ZEROS[k], xv)]));
  const ext = d3.max(series.flat(), d => Math.abs(d[1]));
  const y = d3.scaleLinear().domain([-ext, ext]).range([h, 0]).nice();
  g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(4).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(12));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4));
  g.append("line").attr("class", "zero-line").attr("x1", 0).attr("x2", w).attr("y1", y(0)).attr("y2", y(0));
  axisTitle(g, "x", w / 2, h + 30);
  series.forEach((s, k) => g.append("path").datum(s).attr("class", `l-s${k + 1}`)
    .attr("d", d3.line().x(d => x(d[0])).y(d => y(d[1]))));

  const cross = g.append("line").attr("class", "cross-v").attr("y1", 0).attr("y2", h).style("opacity", 0);
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
    .on("mousemove", event => {
      const xv = Math.max(XM[0], x.invert(d3.pointer(event)[0]));
      cross.attr("x1", x(xv)).attr("x2", x(xv)).style("opacity", 1);
      showTip(event, `<div class="tt-title">x = ${d3.format(".1f")(xv)}</div>` +
        [0, 1, 2].map(k => row(`series-${k + 1}`, `Wave #${k + 1}`, d3.format("+.3f")(wave(ZETA_ZEROS[k], xv)))).join(""));
    })
    .on("mouseleave", () => { cross.style("opacity", 0); hideTip(); });
}

// ---------- 6. why the line matters ----------
const sigInput = document.querySelector("#sigma");
function drawLine() {
  const s = +sigInput.value;
  d3.select("#sigma-out").text(d3.format(".2f")(s));
  const { g, w, h } = frame("#line", 320, { top: 12, right: 92, bottom: 40, left: 80 });
  const x = d3.scaleLog().domain([10, 1e12]).range([0, w]);
  const y = d3.scaleLog().domain([1e-6, 1]).range([h, 0]);
  const xs = d3.range(0, 201).map(i => Math.pow(10, 1 + 11 * i / 200));
  const on = xs.map(v => [v, Math.pow(v, -0.5)]);
  const off = xs.map(v => [v, Math.pow(v, s - 1)]);
  const pct = v => (v >= 0.01 ? d3.format(".0%")(v) : v >= 1e-4 ? d3.format(".2%")(v) : d3.format(".4%")(v));

  g.append("g").attr("class", "axis grid").call(d3.axisLeft(y).ticks(6).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`)
    .call(d3.axisBottom(x).ticks(12).tickFormat(v => {
      const k = Math.log10(v); return Number.isInteger(k) && k % 2 === 1 ? pow10(k) : "";
    }));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6).tickFormat(v => {
    const k = Math.log10(v); return Number.isInteger(k) ? (100 * Math.pow(10, k)).toFixed(Math.max(0, -k - 2)) + "%" : "";
  }));
  axisTitle(g, "x (log scale)", w / 2, h + 34);
  axisTitle(g, "error as a share of x (roughly)", -h / 2, -68, "middle", true);

  const line = d3.line().x(d => x(d[0])).y(d => y(d[1]));
  g.append("path").datum(on).attr("class", "l-s1").attr("d", line);
  g.append("path").datum(off).attr("class", "l-s2").attr("d", line);
  const lab = [{ t: "on line", v: on[200][1] }, { t: "off line", v: off[200][1] }]
    .map(d => ({ ...d, y: y(d.v) })).sort((a, b) => a.y - b.y);
  if (lab[1].y - lab[0].y < 14) lab[1].y = lab[0].y + 14;
  g.selectAll(".direct-label").data(lab).join("text").attr("class", "direct-label")
    .attr("x", w + 8).attr("y", d => d.y).attr("dy", "0.35em").text(d => d.t);

  const cross = g.append("line").attr("class", "cross-v").attr("y1", 0).attr("y2", h).style("opacity", 0);
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
    .on("mousemove", event => {
      const xv = x.invert(d3.pointer(event)[0]);
      cross.attr("x1", x(xv)).attr("x2", x(xv)).style("opacity", 1);
      showTip(event, `<div class="tt-title">x ≈ ${fmtBig(Math.pow(10, Math.round(Math.log10(xv) * 10) / 10))}</div>` +
        row("series-1", "Zero at ½", pct(Math.pow(xv, -0.5))) +
        row("series-2", `Zero at ${s.toFixed(2)}`, pct(Math.pow(xv, s - 1))));
    })
    .on("mouseleave", () => { cross.style("opacity", 0); hideTip(); });

  const big = 1e12;
  d3.select("#line-readout").html(
    `Counting primes up to a trillion (10¹²): with every zero on the line, the error is about <b>${pct(Math.pow(big, -0.5))}</b> of x. ` +
    (s > 0.5
      ? `If a single zero sat at ${s.toFixed(2)}, the error could be around <b>${pct(Math.pow(big, s - 1))}</b>, which is ${fmt(Math.round(Math.pow(big, s - 0.5)))}× worse.`
      : `That is the Riemann Hypothesis.`));
}
sigInput.addEventListener("input", drawLine);

// ---------- boot & resize ----------
function drawAll() {
  drawGrid(); drawCount(); drawError(); drawZeta(); drawMusicFrame(); drawWaves(); drawLine();
}
buildTable();
drawAll();
let rT;
window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(drawAll, 150); });
