import { response } from "./filters.js";

const mint = "#5de2c2", gold = "#ffc574", violet = "#aeabff", dim = "#a2b4c7";
const left = 82, right = 924, width = right - left;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const round = x => Math.round(x * 100) / 100;
const format = x => x === -Infinity ? "−∞" : x === Infinity ? "∞" : String(Number(x.toPrecision(4)));
const hz = x => Math.abs(x) >= 1e9 ? format(x / 1e9) + "G" : Math.abs(x) >= 1e6 ? format(x / 1e6) + "M"
  : Math.abs(x) >= 1000 ? format(x / 1000) + "k" : format(x);

// Eight Menlo characters fit between the grid and either edge of the viewBox.
function tickText(x, unit) {
  const text = unit === "Hz" ? hz(x) : format(x);
  if (text.length <= 8) return text;
  for (let digits = 2; digits > 0; digits--) {
    const short = x.toExponential(digits).replace("e+", "e");
    if (short.length <= 8) return short;
  }
  return x.toExponential(0).replace("e+", "e");
}

function escape(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function label(x, y, content, color = dim, size = 15, anchor = "start") {
  return '<text x="' + round(x) + '" y="' + round(y) + '" font-size="' + size +
    '" fill="' + color + '" text-anchor="' + anchor + '">' + escape(content) + '</text>';
}
function line(x1, y1, x2, y2, color = "#27374d") {
  return '<path d="M' + round(x1) + ' ' + round(y1) + 'L' + round(x2) + ' ' + round(y2) +
    '" stroke="' + color + '"/>';
}
function frame(title, tag, height, body, foot) {
  return '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="960" height="' + height +
    '" viewBox="0 0 960 ' + height + '"><title>' + escape(title) + '</title><desc>' + escape(tag + ' · ' + foot) +
    '</desc><rect width="960" height="' + height + '" rx="18" fill="#101b2b"/>' +
    '<g font-family="Menlo, monospace"><rect x="32" y="29" width="5" height="22" rx="2" fill="' + mint + '"/>' +
    label(52, 48, title, "#f2f7ff", 23) + label(right, 47, tag, dim, 15, "end") + body +
    line(32, height - 55, right, height - 55) + label(32, height - 22, foot, "#cbd9ed", 16) + '</g></svg>';
}

function scale(lo, hi, top, bottom) {
  return v => bottom - (bottom - top) * (clamp(v, lo, hi) - lo) / (hi - lo);
}
function grid(lo, hi, top, bottom, steps) {
  const y = scale(lo, hi, top, bottom);
  let out = "";
  for (let j = 0; j <= steps; j++) {
    const v = lo + j * (hi - lo) / steps;
    out += line(left, y(v), right, y(v), v === 0 ? "#526681" : "#27374d");
    out += label(left - 12, y(v) + 5, tickText(v), dim, 14, "end");
  }
  return out;
}
function ticks(values, x, top, bottom, unit) {
  return values.map(v => line(x(v), top, x(v), bottom) +
    label(x(v), bottom + 25, tickText(v, unit), dim, 14, "middle")).join("") +
    label(24, bottom + 25, unit, mint, 14);
}
function trace(indices, x, y, color, split = () => false) {
  let path = "";
  for (let i = 0; i < indices.length; i++) {
    const j = indices[i];
    path += (!i || split(j, indices[i - 1]) ? "M" : "L") + round(x(j)) + " " + round(y(j));
  }
  if (indices.length === 1) path += "h1";
  return '<path fill="none" stroke="' + color + '" stroke-width="2.15" stroke-linecap="round" ' +
    'stroke-linejoin="round" d="' + path + '"/>';
}

// Retain both extrema in each horizontal bucket. Narrow impulses survive scaling.
function envelope(xs) {
  const stride = Math.ceil(xs.length / 760), indices = [];
  for (let j = 0; j < xs.length; j += stride) {
    let min = j, max = j;
    for (let k = j + 1; k < Math.min(xs.length, j + stride); k++) {
      if (xs[k] < xs[min]) min = k;
      if (xs[k] > xs[max]) max = k;
    }
    indices.push(Math.min(min, max));
    if (min !== max) indices.push(Math.max(min, max));
  }
  return indices;
}

export function waveformSVG(result) {
  const {size, rate, input, output, filter, transform} = result;
  const series = [[output.re, mint]];
  if (output.im) series.push([output.im, violet]);
  if (filter) series.unshift([input.re, "#62788e"]);
  let peak = 0;
  for (const [samples] of series) for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const limit = peak || 1;
  const duration = 1000 * Math.max(1, size - 1) / rate;
  const y = scale(-limit, limit, 90, 344), x = i => left + width * i / Math.max(1, size - 1);
  let body = grid(-limit, limit, 90, 344, 4) +
    ticks([0, 1, 2, 3, 4, 5, 6].map(v => v * duration / 6), ms => left + width * ms / duration, 90, 344, "ms");
  for (const [samples, color] of series) body += trace(envelope(samples), x, i => y(samples[i]), color);
  return frame(transform === "ifft" ? "Inverse FFT" : "Waveform", size + " samples   /   " + hz(rate) + " Hz",
    450, body, "Peak " + format(peak) + "    •    Real in mint" + (output.im ? "    •    Imaginary in violet" : "") +
      (filter ? "    •    Input in grey" : ""));
}

function logAxis(lo, hi, steps) {
  const span = Math.log(hi / lo);
  return {x: f => left + width * Math.log(clamp(Math.abs(f), lo, hi) / lo) / span,
    values: Array.from({length: steps + 1}, (_, k) => lo * Math.exp(span * k / steps))};
}

export function spectrumSVG(s) {
  const {bins, df, fs, complex, peaks, window, enbw} = s;
  const lo = Math.min(df, fs / 4), hi = fs / 2;
  const {x, values} = logAxis(lo, hi, 6);
  let ceiling = 0;
  for (const b of bins) if (b.index) ceiling = Math.max(ceiling, Math.ceil((b.dbfs - 1e-8) / 20) * 20);
  const y = scale(ceiling - 120, ceiling, 108, 376);
  let body = grid(ceiling - 120, ceiling, 108, 376, 6) + ticks(values, x, 108, 376, "Hz");
  if (complex) body += label(left, 80, "+f in mint    −f in violet    |f| on log axis", violet, 14);
  for (const sign of complex ? [-1, 1] : [1]) {
    const rows = bins.filter(b => b.frequency * sign > 0);
    if (!rows.length) continue;
    body += trace(envelope(rows.map(b => b.dbfs)), i => x(rows[i].frequency),
      i => y(rows[i].dbfs), sign > 0 ? mint : violet);
  }
  const occupied = [];
  for (const p of peaks) {
    if (occupied.length >= 4 || p.dbfs < ceiling - 108) break;
    const px = x(bins[p.index].frequency), py = y(p.dbfs);
    const text = hz(p.frequency) + " Hz";
    const half = 5 * text.length + 5, tx = clamp(px, left + half, right - half);
    if (occupied.some(v => Math.abs(v.x - tx) < half + v.half && Math.abs(v.y - py) < 30)) continue;
    occupied.push({x: tx, y: py, half});
    body += '<circle cx="' + round(px) + '" cy="' + round(py) + '" r="4" fill="' + gold + '"/>' +
      label(tx, py - 12, text, gold, 14, "middle");
  }
  const m = s.metrics;
  const foot = m ? "THD " + format(100 * m.thd) + "%    •    SNR " + format(m.snr) +
    " dB    •    SINAD " + format(m.sinad) + " dB" : "DC " + format(bins[0].linear) +
      "    •    ENBW " + format(enbw) + " bins";
  return frame("Spectrum  /  dBFS", window + "   /   Δf " + hz(df) + " Hz   /   N " + s.n, 480, body, foot);
}

export function bodeSVG(filter, rows) {
  const {x, values} = logAxis(rows[0].frequency, filter.fs / 2, 4);
  const levels = rows.map(r => r.db);
  const high = Math.max(0, ...levels), low = Math.max(-120, Math.min(0, ...levels));
  const step = [1, 2, 3, 5, 10, 20, 30, 40, 60].find(v => 4 * v >= high - low - 1e-8) ?? 80;
  const top = Math.ceil((high - 1e-8) / step) * step, bottom = top - 5 * step;
  const y = scale(bottom, top, 106, 284), phase = scale(-180, 180, 364, 542);
  const indices = rows.map((_, i) => i), at = i => x(rows[i].frequency);
  let body = label(left, 84, "MAGNITUDE   dB", mint, 14) + grid(bottom, top, 106, 284, 5) +
    label(left, 342, "PHASE   degrees", violet, 14) + grid(-180, 180, 364, 542, 4);
  body += ticks(values, x, 106, 284, "Hz") + ticks(values, x, 364, 542, "Hz") +
    line(x(filter.f), 106, x(filter.f), 284, gold) + line(x(filter.f), 364, x(filter.f), 542, gold) +
    trace(indices, at, i => y(rows[i].db), mint) +
    trace(indices.filter(i => rows[i].groupDelay !== null), at, i => phase(rows[i].phaseDegrees), violet,
      (i, j) => i !== j + 1 || Math.abs(rows[i].phaseDegrees - rows[j].phaseDegrees) > 180);
  const delay = response(filter, filter.f).groupDelay;
  const radius = filter.stable && format(filter.radius) === "1" ? "< 1" : format(filter.radius);
  const foot = (filter.stable ? "Stable" : "Unstable") + "    •    max |p| " + radius +
    "    •    Delay at " + hz(filter.f) + " Hz    " + (delay === null ? "undefined" : format(delay) + " samples");
  return frame("Bode response", filter.kind.toUpperCase() + "   /   " + filter.type +
    "   /   " + hz(filter.fs) + " Hz", 646, body, foot);
}
