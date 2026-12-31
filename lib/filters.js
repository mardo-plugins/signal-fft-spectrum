import { sin, cos, power10 } from "./math.js";
import { makeWindow, unwrap } from "./window.js";

function checkFrequency(fs, f) {
  if (!Number.isFinite(fs) || !Number.isFinite(f) || !(f > 0 && f < fs / 2)) {
    throw new RangeError("Cutoff must be between zero and Nyquist");
  }
}

// Use u = (1-z⁻¹)/(1+z⁻¹) and retain L + M u + H u² for each RBJ
// polynomial. Expanding first loses small cutoffs in 1 ± cos(ω).
function halfAngle(fs, f) {
  const high = f > fs / 4;
  const x = Math.PI * ((high ? fs / 2 - f : f) / fs);
  return high ? [cos(x), sin(x)] : [sin(x), cos(x)];
}

function roots([l, m, h]) {
  // After clearing (1+z⁻¹)² the reduced discriminant is M² - 4LH.
  const a = l + h + m, b = h - l, d = m * m - 4 * l * h;
  if (d < 0) {
    const im = Math.sqrt(-d) / a;
    return [{re: b / a, im}, {re: b / a, im: -im}];
  }
  const q = b + (b < 0 ? -1 : 1) * Math.sqrt(d);
  return [{re: q / a, im: 0}, {re: q === 0 ? 0 : (l + h - m) / q, im: 0}];
}

// RBJ cookbook. Bandpass has unity peak gain. Shelves use slope S in place of Q.
export function biquad(type, fs, f, q = Math.SQRT1_2, gainDb = 0) {
  checkFrequency(fs, f);
  const shelf = type === "lowshelf" || type === "highshelf";
  if (!Number.isFinite(q) || q <= 0 || (shelf && q > 1)) throw new RangeError("Invalid Q or shelf slope");
  if (!Number.isFinite(gainDb) || Math.abs(gainDb) > 120) throw new RangeError("Gain must be within ±120 dB");
  const [s, c] = halfAngle(fs, f), l = s * s, h = c * c;
  if (l * h === 0) throw new RangeError("Cutoff too close to zero or Nyquist");
  const alpha = s * c / q, A = power10(gainDb / 40);
  let denominator = [l, alpha, h], numerator;
  switch (type) {
    case "lowpass": numerator = [l, 0, 0]; break;
    case "highpass": numerator = [0, 0, h]; break;
    case "bandpass": numerator = [0, alpha, 0]; break;
    case "notch": numerator = [l, 0, h]; break;
    case "peaking":
      numerator = [l, alpha * A, h];
      denominator = [l, alpha / A, h];
      break;
    case "lowshelf":
    case "highshelf": {
      const mid = Math.sqrt(A) * s * c * Math.sqrt((A + 1 / A) * (1 / q - 1) + 2);
      const low = type === "lowshelf";
      numerator = low ? [A * A * l, A * mid, A * h] : [A * l, A * mid, A * A * h];
      denominator = low ? [l, mid, A * h] : [A * l, mid, h];
      break;
    }
    default: throw new RangeError("Unknown biquad type");
  }
  const a0 = denominator[0] + denominator[2] + denominator[1];
  const coefficients = ([x, y, z]) => [(x + z + y) / a0, 2 * (x - z) / a0, (x + z - y) / a0];
  const a = coefficients(denominator), b = coefficients(numerator);
  const poles = roots(denominator), zeros = roots(numerator);
  const radius = Math.max(...poles.map(p => Math.hypot(p.re, p.im)));
  if (!Number.isFinite(radius) || zeros.some(z => !Number.isFinite(z.re + z.im))) {
    throw new RangeError("Ill-conditioned filter");
  }
  return {kind: "biquad", type, fs, f, a, b, numerator, denominator, poles, zeros, radius, stable: radius < 1};
}

export function fir(type, fs, f, taps, windowName = "hamming", upper) {
  checkFrequency(fs, f);
  if (!Number.isInteger(taps) || taps < 3 || taps % 2 !== 1 || taps > 65535) {
    throw new RangeError("FIR needs 3–65535 odd taps");
  }
  const dual = type === "bandpass" || type === "bandstop";
  if (!dual && type !== "lowpass" && type !== "highpass") throw new RangeError("Unknown FIR type");
  if (dual) {
    checkFrequency(fs, upper);
    if (upper <= f) throw new RangeError("Upper edge must exceed lower edge");
  }
  const {weights} = makeWindow(windowName, taps, false);
  const mid = (taps - 1) / 2;
  const center = dual ? Math.PI * ((upper + f) / fs) : 0;
  const ref = type === "highpass" ? Math.PI : type === "bandpass" ? center : 0;
  const lo = 2 * (f / fs), hi = 2 * ((fs / 2 - (dual ? upper : f)) / fs);
  const sinc = x => x === 0 ? 1 : sin(x) / x;
  // Factor out passband width before normalizing narrow filters. Use a
  // modulated lowpass at Nyquist instead of subtracting nearly equal sincs.
  let gain = 0, norm = 0;
  const b = Array.from(weights, (_, j) => {
    const k = j - mid;
    let ideal;
    if (type === "lowpass") ideal = sinc(Math.PI * lo * k);
    else if (type === "bandpass") ideal = cos(center * k) * sinc(Math.PI * ((upper - f) / fs) * k);
    else {
      const high = (k % 2 ? -1 : 1) * sinc(Math.PI * hi * k);
      ideal = type === "highpass" ? high : lo * sinc(Math.PI * lo * k) + hi * high;
    }
    const value = weights[mid - Math.abs(k)] * ideal;
    norm += Math.abs(value);
    gain += value * cos(ref * k);
    return value;
  });
  if (!Number.isFinite(gain) || Math.abs(gain) <= 1e-12 * norm) throw new RangeError("Degenerate FIR response");
  return {kind: "fir", type, fs, f, a: [1], b: b.map(v => v / gain),
    poles: Array.from({length: taps - 1}, () => ({re: 0, im: 0})), radius: 0, stable: true};
}

// Evaluate the polynomial and its first moment at z⁻¹ in one Horner pass.
// Their ratio gives the logarithmic derivative, avoiding phase differencing.
function polynomial(c, cos, sin) {
  let r = 0, i = 0, mr = 0, mi = 0;
  for (let j = c.length - 1; j >= 0; j--) {
    const re = cos * r + sin * i + c[j], moment = cos * mr + sin * mi + j * c[j];
    i = cos * i - sin * r; r = re;
    mi = cos * mi - sin * mr; mr = moment;
  }
  const power = r * r + i * i;
  return {r, i, power, delay: power ? (r * mr + i * mi) / power : 0};
}

// On the unit circle u = i tan(ω/2). Multiply both polynomials by cos²(ω/2)
// to stay finite at Nyquist. Delay is minus the derivative of the argument.
function section([l, m, h], s, c) {
  const low = l * (c * c), high = h * (s * s);
  const r = low - high, i = m * s * c, power = r * r + i * i;
  return {r, i, power, delay: power ? -0.5 * m * (low + high) / power : 0};
}

export function response(filter, frequency) {
  if (!Number.isFinite(frequency) || frequency < 0 || frequency > filter.fs / 2) {
    throw new RangeError("Frequency outside [0, Nyquist]");
  }
  let x, y;
  if (filter.denominator) {
    const [s, c] = halfAngle(filter.fs, frequency);
    x = section(filter.numerator, s, c);
    y = section(filter.denominator, s, c);
  } else {
    const w = 2 * Math.PI * (frequency / filter.fs);
    const c = cos(w), s = sin(w);
    x = polynomial(filter.b, c, s);
    y = polynomial(filter.a, c, s);
  }
  if (!(y.power > 0)) throw new RangeError("Singular filter response");
  const re = (x.r * y.r + x.i * y.i) / y.power, im = (x.i * y.r - x.r * y.i) / y.power;
  const magnitude = Math.hypot(re, im);
  // The factored biquad gives exact zeros. A very deep but finite stopband
  // still has phase and delay, even below the FIR roundoff threshold.
  const zero = filter.denominator ? magnitude === 0 : magnitude < 1e-13;
  const phase = zero ? 0 : Math.atan2(im, re);
  // Symmetric odd-length FIRs have exact linear phase away from their nulls.
  const delay = filter.kind === "fir" ? (filter.b.length - 1) / 2 : x.delay - y.delay;
  if (!Number.isFinite(magnitude) || (!zero && !Number.isFinite(delay))) {
    throw new RangeError("Ill-conditioned filter response");
  }
  return {frequency, re, im, magnitude, db: zero ? -Infinity : 20 * Math.log10(magnitude),
    phase, phaseDegrees: phase * 180 / Math.PI, groupDelay: zero ? null : delay};
}

export function sweep(filter, points = 384) {
  if (!Number.isInteger(points) || points < 2 || points > 65536) throw new RangeError("Invalid sweep size");
  const nyquist = filter.fs / 2;
  const decades = Math.max(4, 1 + Math.log10(nyquist / filter.f));
  if (!Number.isFinite(decades) || decades > 307) throw new RangeError("Cutoff too close to zero");
  const rows = Array.from({length: points}, (_, i) =>
    response(filter, nyquist * power10(decades * (i / (points - 1) - 1))));
  // Pin the nearest interior sample to the design frequency. In particular
  // even a very narrow notch now includes the actual transmission zero.
  if (points > 2 && filter.f > rows[0].frequency) {
    const fraction = 1 + Math.log10(filter.f / nyquist) / decades;
    const index = Math.max(1, Math.min(points - 2, Math.round(fraction * (points - 1))));
    rows[index] = response(filter, filter.f);
  }
  const phases = unwrap(rows.map(row => row.phase));
  rows.forEach((row, i) => { row.unwrappedDegrees = phases[i] * 180 / Math.PI; });
  return rows;
}

export function filterSamples(filter, samples) {
  if (!filter.stable) throw new RangeError("Unstable filter");
  for (const sample of samples) if (!Number.isFinite(sample)) throw new RangeError("Non-finite input sample");
  const {a, b} = filter, output = new Float64Array(samples.length);
  if (filter.denominator) {
    // Trapezoidal state-variable realization. The expanded coefficients can
    // round to a pole at ±1 for a valid cutoff very close to either endpoint.
    const [l, m, h] = filter.denominator, [x, y, z] = filter.numerator;
    if (x === l && y === m && z === h) {
      output.set(samples);
      return output;
    }
    const g = Math.sqrt(l / h), k = m / Math.sqrt(l * h);
    const scale = 1 / (1 + g * (g + k)), mix = g * scale;
    const lowGain = x / l, bandGain = y / Math.sqrt(l * h), highGain = z / h;
    let state1 = 0, state2 = 0;
    for (let n = 0; n < samples.length; n++) {
      const delta = samples[n] - state2;
      const high = scale * (delta - (g + k) * state1);
      const band = scale * state1 + mix * delta;
      const low = state2 + g * band;
      state1 = 2 * band - state1;
      state2 = 2 * low - state2;
      const value = lowGain * low + bandGain * band + highGain * high;
      if (!Number.isFinite(value)) throw new RangeError("Non-finite filtered sample");
      output[n] = value;
    }
    return output;
  }
  for (let n = 0; n < samples.length; n++) {
    let value = 0;
    for (let k = 0; k < b.length && k <= n; k++) value += b[k] * samples[n - k];
    for (let k = 1; k < a.length && k <= n; k++) value -= a[k] * output[n - k];
    if (!Number.isFinite(value)) throw new RangeError("Non-finite filtered sample");
    output[n] = value;
  }
  return output;
}
