import { cos } from "./math.js";
// Cosine series in ascending order. Radius counts bins on each side of
// a coherent spectral line, excluding the first null.
const series = {
  rectangular: [1],
  hann: [0.5, -0.5],
  hamming: [0.54, -0.46],
  blackman: [0.42, -0.5, 0.08],
  "blackman-harris": [0.35875, -0.48829, 0.14128, -0.01168],
  "flat-top": [0.21557895, -0.41663158, 0.277263158, -0.083578947, 0.006947368]
};

export function makeWindow(name, n, periodic = true) {
  const key = name.toLowerCase();
  if (!Object.hasOwn(series, key)) throw new RangeError("Unknown window");
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError("Invalid window length");
  const coefficients = series[key];
  const weights = new Float64Array(n);
  let sum = 0, sumSquares = 0;
  for (let k = 0; k < n; k++) {
    const phase = 2 * Math.PI * k / (periodic ? n : Math.max(1, n - 1));
    let w = coefficients[0];
    for (let j = 1; j < coefficients.length; j++) w += coefficients[j] * cos(j * phase);
    if (n === 1) w = 1;
    weights[k] = w;
    sum += w; sumSquares += w * w;
  }
  if (Math.abs(sum) < 1e-12) throw new RangeError("Window has zero gain at this length");
  return {name: key, weights, gain: sum / n, enbw: n * sumSquares / (sum * sum),
    sum, sumSquares, radius: coefficients.length - 1};
}

export function unwrap(phases) {
  let offset = 0;
  return phases.map((phase, k) => {
    if (k) {
      const delta = phase - phases[k - 1];
      // At an ambiguous half-turn retain the incoming direction.
      if (delta > Math.PI + 1e-12) offset -= 2 * Math.PI;
      if (delta < -Math.PI - 1e-12) offset += 2 * Math.PI;
    }
    return phase + offset;
  });
}
