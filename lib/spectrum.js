import { fft } from "./fft.js";
import { makeWindow, unwrap } from "./window.js";

function findPeaks(bins, df, floor, complex, n) {
  const peaks = [];
  // Compare like-scaled FFT magnitudes. One-sided amplitude doubling must
  // not turn a DC or Nyquist window skirt into a larger neighbouring peak.
  const levels = bins.map((b, i) => !complex && i && 2 * i !== n ? b.linear / 2 : b.linear);
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i];
    if (!i || b.linear <= floor) continue;
    const left = levels[i - 1], peak = levels[i], right = levels[i + 1] ?? (complex ? levels[0] : 0);
    if (peak <= left + floor || peak < right - floor) continue;
    let delta = 0;
    if (left > floor && right > floor) {
      const a = 20 * Math.log10(left / peak), c = 20 * Math.log10(right / peak);
      if (a + c < -1e-10) delta = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / (a + c)));
    }
    let frequency = b.frequency + delta * df;
    if (complex && frequency > n * df / 2) frequency -= n * df;
    peaks.push({index: i, frequency, dbfs: b.dbfs, linear: b.linear});
  }
  peaks.sort((a, b) => Math.round(b.dbfs * 1e8) - Math.round(a.dbfs * 1e8) || a.index - b.index);
  return peaks;
}

function distortion(bins, df, radius, f0, nyquist) {
  if (!(f0 > 0)) return null;
  const used = new Uint8Array(bins.length);
  // Allocate each bin once. DC, the fundamental and harmonics have priority
  // in that order. No folding of harmonics above the Nyquist limit.
  function band(center) {
    let sum = 0;
    for (let i = Math.max(0, center - radius); i <= Math.min(bins.length - 1, center + radius); i++) {
      if (!used[i] && bins[i].dbfs !== -Infinity) sum += bins[i].power;
      used[i] = 1;
    }
    return sum;
  }
  band(0);
  const signal = band(Math.min(bins.length - 1, Math.round(f0 / df)));
  if (!signal) return null;
  let harmonics = 0, noise = 0;
  for (let h = 2; h <= 10 && h * f0 <= nyquist; h++) {
    harmonics += band(Math.min(bins.length - 1, Math.round(h * f0 / df)));
  }
  for (let k = 0; k < bins.length; k++) if (!used[k] && bins[k].dbfs !== -Infinity) noise += bins[k].power;
  // Below the numeric floor a ratio of two roundoff residuals has no meaning.
  if (noise < signal * 1e-24) noise = 0;
  if (harmonics < signal * 1e-24) harmonics = 0;
  return {fundamental: f0, signal, harmonics, noise,
    thd: Math.sqrt(harmonics / signal), thdDb: 10 * Math.log10(harmonics / signal),
    snr: 10 * Math.log10(signal / noise), sinad: 10 * Math.log10(signal / (noise + harmonics))};
}

export function analyze(re, im, fs, windowName = "rectangular", fundamental) {
  const n = re.length, df = fs / n;
  if (!Number.isFinite(fs) || fs <= 0 || !df) throw new RangeError("Invalid sample rate");
  if (fundamental !== undefined && (!Number.isFinite(fundamental) || !(fundamental > 0 && fundamental <= fs / 2) || im !== undefined)) {
    throw new RangeError("Specify a positive fundamental up to Nyquist on real data");
  }
  const win = makeWindow(windowName, n);
  function apply(samples) {
    return Float64Array.from(samples, (x, i) => {
      if (!Number.isFinite(x)) throw new RangeError("Non-finite sample");
      return x * win.weights[i];
    });
  }
  const complex = im !== undefined;
  const result = fft(apply(re), complex ? apply(im) : undefined);
  const count = complex ? n : Math.floor(n / 2) + 1;
  const bins = [];
  let max = 0;
  for (let i = 0; i < count; i++) {
    const r = result.re[i], s = result.im[i];
    const scale = !complex && i !== 0 && 2 * i !== n ? 2 : 1;
    const linear = scale * Math.hypot(r, s) / Math.abs(win.sum);
    max = Math.max(max, linear);
    const psd = scale * (r * r + s * s) / (fs * win.sumSquares);
    if (!Number.isFinite(linear) || !Number.isFinite(psd * df)) throw new RangeError("Spectrum exceeds numeric range");
    bins.push({index: i, frequency: (i > n / 2 ? i - n : i) * df, re: r, im: s,
      linear, dbfs: 20 * Math.log10(linear), psd, power: psd * df, phase: Math.atan2(s, r)});
  }
  const floor = max * 1e-12;
  for (const b of bins) {
    if (b.linear <= floor) { b.phase = 0; b.dbfs = -Infinity; }
    if (Math.abs(Math.abs(b.phase) - Math.PI) < 1e-12) b.phase = Math.PI;
    b.phaseDegrees = b.phase * 180 / Math.PI;
  }
  const unwrapped = unwrap(bins.map(b => b.phase));
  for (const b of bins) {
    b.unwrapped = unwrapped[b.index];
    b.unwrappedDegrees = b.unwrapped * 180 / Math.PI;
  }
  const constant = re.every(x => x === re[0]) && (!complex || im.every(x => x === im[0]));
  const peaks = constant ? [] : findPeaks(bins, df, floor, complex, n);
  const metrics = complex || constant ? null : distortion(bins, df, win.radius, fundamental ?? peaks[0]?.frequency, fs / 2);
  return {n, fs, df, complex, floor, window: win.name, gain: win.gain, enbw: win.enbw,
    enbwHz: df * win.enbw, bins, peaks, metrics, ...result};
}
