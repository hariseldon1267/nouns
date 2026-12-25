// Turns an Artillery JSON log (`artillery run --output x.json`) into a
// self-contained HTML report. Artillery 2 dropped its own `artillery report`
// command in favour of its cloud service; this keeps reports local.
//
//   node artillery/report.mjs <run.json> [out.html]     (default: same name, .html)
//
// What's in it:
//   - summary: every counter, and every histogram's min/median/p95/p99/max
//   - one chart per metric over time (Artillery's 10 s periods): counters as
//     totals per period, histograms as their p95 per period. One series per
//     chart on purpose: the metrics have different units and scales, and
//     two y-axes on one chart mislead.
//   - each chart has a crosshair tooltip and a data table under it.

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const [input, outArg] = process.argv.slice(2)
if (!input) {
  console.error("usage: node artillery/report.mjs <run.json> [out.html]")
  process.exit(2)
}
const out = outArg ?? input.replace(/\.json$/, "") + ".html"
const log = JSON.parse(readFileSync(input, "utf8"))
const { aggregate, intermediate } = log

// Counters worth a chart (others still appear in the summary table).
const CHART_COUNTERS = ["vusers.created", "vusers.completed", "vusers.failed", "socket.connected", "socket.messages_received", "match.games_started"]

const periods = intermediate.map((p) => Number(p.period))
const series = []
for (const name of CHART_COUNTERS) {
  if (!(name in (aggregate.counters ?? {}))) continue
  series.push({ name, unit: "per 10 s", values: intermediate.map((p) => p.counters?.[name] ?? 0) })
}
for (const name of Object.keys(aggregate.summaries ?? {})) {
  if (name.startsWith("vusers.session_length")) continue // ~equals think time, not informative per period
  series.push({ name: `${name} (p95)`, unit: "ms", values: intermediate.map((p) => p.summaries?.[name]?.p95 ?? null) })
}

const data = {
  title: path.basename(input, ".json"),
  started: aggregate.firstMetricAt,
  ended: aggregate.lastMetricAt,
  counters: aggregate.counters ?? {},
  summaries: aggregate.summaries ?? {},
  periods,
  series
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${data.title}</title>
<style>
  :root { --surface: #ffffff; --page: #f6f6f6; --text: #191919; --text-2: #666666; --grid: #e6e6e6; --series: #257de0; --bad: #dc3c3d; }
  @media (prefers-color-scheme: dark) {
    :root { --surface: #191919; --page: #111111; --text: #efefef; --text-2: #9c9c9c; --grid: #333333; --series: #338ced; --bad: #eb6263; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: var(--page); color: var(--text); font: 14px/1.45 system-ui, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  .meta { color: var(--text-2); margin-bottom: 20px; }
  .card { background: var(--surface); border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(460px, 1fr)); gap: 16px; }
  .grid .card { margin: 0; }
  table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  th, td { text-align: right; padding: 4px 8px; border-bottom: 1px solid var(--grid); }
  th:first-child, td:first-child { text-align: left; }
  th { color: var(--text-2); font-weight: 500; }
  .bad { color: var(--bad); font-weight: 600; }
  .chart { position: relative; }
  .chart svg { display: block; width: 100%; height: 200px; overflow: visible; }
  .axis text { fill: var(--text-2); font-size: 11px; }
  .gridline { stroke: var(--grid); stroke-width: 1; }
  .line { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; }
  .dot { fill: var(--series); stroke: var(--surface); stroke-width: 2; }
  .hair { stroke: var(--text-2); stroke-width: 1; }
  .tip { position: absolute; pointer-events: none; background: var(--surface); color: var(--text); border: 1px solid var(--grid);
         border-radius: 6px; padding: 6px 8px; font-size: 12px; white-space: nowrap; box-shadow: 0 2px 8px rgb(0 0 0 / .15); }
  .tip strong { display: block; font-size: 14px; }
  details { margin-top: 8px; color: var(--text-2); }
  details table { color: var(--text); margin-top: 6px; }
</style>
</head>
<body>
<h1></h1>
<div class="meta"></div>
<div class="card"><h2>Counters (whole run)</h2><table id="counters"><thead><tr><th>metric</th><th>total</th></tr></thead><tbody></tbody></table></div>
<div class="card"><h2>Timings (whole run, ms)</h2><table id="summaries"><thead><tr><th>metric</th><th>count</th><th>min</th><th>median</th><th>p95</th><th>p99</th><th>max</th></tr></thead><tbody></tbody></table></div>
<h2>Over time (10 s periods)</h2>
<div class="grid" id="charts"></div>
<script>
const DATA = ${JSON.stringify(data)};
const NS = "http://www.w3.org/2000/svg";
const fmt = (v) => v == null ? "–" : Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString("en-US") : String(+v.toFixed(2));
const clock = (t) => new Date(t).toTimeString().slice(0, 8);
const el = (tag, attrs = {}, text) => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

document.querySelector("h1").textContent = DATA.title;
document.querySelector(".meta").textContent = clock(DATA.started) + " – " + clock(DATA.ended) + " · " + new Date(DATA.started).toDateString();

const ctb = document.querySelector("#counters tbody");
for (const [k, v] of Object.entries(DATA.counters)) {
  const tr = el("tr"); tr.append(el("td", {}, k));
  const td = el("td", {}, fmt(v)); if ((k === "vusers.failed" || k.startsWith("errors.")) && v > 0) td.className = "bad";
  tr.append(td); ctb.append(tr);
}
const stb = document.querySelector("#summaries tbody");
for (const [k, s] of Object.entries(DATA.summaries)) {
  const tr = el("tr"); tr.append(el("td", {}, k));
  for (const f of ["count", "min", "median", "p95", "p99", "max"]) tr.append(el("td", {}, fmt(s[f])));
  stb.append(tr);
}

// Round an axis max up to a "nice" number so gridlines land on readable values.
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; }

for (const s of DATA.series) {
  const card = el("div", { class: "card" });
  card.append(el("h2", {}, s.name + " · " + s.unit));
  const wrap = el("div", { class: "chart" }); card.append(wrap);
  const W = 600, H = 200, L = 52, R = 8, T = 8, B = 22;
  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": s.name + " per period" });
  const vals = s.values, n = vals.length;
  const max = niceMax(Math.max(0, ...vals.filter((v) => v != null)));
  const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const axis = svgEl("g", { class: "axis" });
  for (let k = 0; k <= 4; k++) {
    const v = (max / 4) * k;
    axis.append(svgEl("line", { class: "gridline", x1: L, x2: W - R, y1: y(v), y2: y(v) }));
    const t = svgEl("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }); t.textContent = fmt(v); axis.append(t);
  }
  const step = Math.max(1, Math.ceil(n / 6));
  for (let i = 0; i < n; i += step) {
    const t = svgEl("text", { x: x(i), y: H - 4, "text-anchor": "middle" }); t.textContent = clock(DATA.periods[i]); axis.append(t);
  }
  svg.append(axis);
  let d = "", pen = false;
  vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? "L" : "M") + x(i) + " " + y(v); pen = true; });
  svg.append(svgEl("path", { class: "line", d }));
  const hair = svgEl("line", { class: "hair", y1: T, y2: H - B, visibility: "hidden" });
  const dot = svgEl("circle", { class: "dot", r: 5, visibility: "hidden" });
  svg.append(hair, dot);
  const tip = el("div", { class: "tip" }); tip.hidden = true;
  const hit = svgEl("rect", { x: L, y: 0, width: W - L - R, height: H, fill: "transparent" });
  svg.append(hit);
  const move = (evt) => {
    const box = svg.getBoundingClientRect();
    const px = ((evt.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))));
    hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", "visible");
    if (vals[i] != null) { dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(vals[i])); dot.setAttribute("visibility", "visible"); } else dot.setAttribute("visibility", "hidden");
    tip.replaceChildren(el("strong", {}, fmt(vals[i]) + (s.unit === "ms" ? " ms" : "")), document.createTextNode(clock(DATA.periods[i])));
    tip.hidden = false;
    const left = (x(i) / W) * box.width;
    tip.style.left = Math.min(left + 10, box.width - tip.offsetWidth) + "px";
    tip.style.top = "4px";
  };
  hit.addEventListener("pointermove", move);
  hit.addEventListener("pointerleave", () => { tip.hidden = true; hair.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); });
  wrap.append(svg, tip);
  const det = el("details"); det.append(el("summary", {}, "Data table"));
  const tbl = el("table"); const head = el("tr"); head.append(el("th", {}, "period end"), el("th", {}, s.unit === "ms" ? "p95 (ms)" : "count"));
  tbl.append(head);
  vals.forEach((v, i) => { const tr = el("tr"); tr.append(el("td", {}, clock(DATA.periods[i])), el("td", {}, fmt(v))); tbl.append(tr); });
  det.append(tbl); card.append(det);
  document.querySelector("#charts").append(card);
}
</script>
</body>
</html>
`
writeFileSync(out, html)
console.log(`report: ${out}`)
