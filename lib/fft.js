import { sin, cos } from "./math.js";
// Split-complex, natural-order transforms. Only scratch buffers are mutated.
function radix2(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n / 2;
    while (j >= bit) {
      j -= bit;
      bit /= 2;
    }
    j += bit;
    if (i < j) {
      const r = re[j], s = im[j];
      re[j] = re[i]; im[j] = im[i];
      re[i] = r; im[i] = s;
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (inverse ? 2 : -2) * Math.PI / size;
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const wr = cos(angle * k), wi = sin(angle * k);
      for (let i = k; i < n; i += size) {
        const j = i + half;
        const r = wr * re[j] - wi * im[j], s = wi * re[j] + wr * im[j];
        re[j] = re[i] - r; im[j] = im[i] - s;
        re[i] += r; im[i] += s;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n; im[i] /= n;
    }
  }
}

function bluestein(re, im) {
  const n = re.length;
  let m = 1;
  while (m < 2 * n - 1) m *= 2;
  const ar = new Float64Array(m), ai = new Float64Array(m);
  const br = new Float64Array(m), bi = new Float64Array(m);
  // 2jk = j² + k² − (j−k)². Keep the phase bounded even for long primes.
  for (let k = 0; k < n; k++) {
    const angle = Math.PI * (k * k % (2 * n)) / n;
    const c = cos(angle), s = sin(angle);
    ar[k] = re[k] * c + im[k] * s;
    ai[k] = im[k] * c - re[k] * s;
    br[k] = re[k] = c; bi[k] = im[k] = s;
    if (k) { br[m - k] = c; bi[m - k] = s; }
  }
  radix2(ar, ai, false);
  radix2(br, bi, false);
  for (let k = 0; k < m; k++) {
    const r = ar[k] * br[k] - ai[k] * bi[k];
    ai[k] = ar[k] * bi[k] + ai[k] * br[k];
    ar[k] = r;
  }
  radix2(ar, ai, true);
  for (let k = 0; k < n; k++) {
    const c = re[k], s = im[k];
    re[k] = ar[k] * c + ai[k] * s;
    im[k] = ai[k] * c - ar[k] * s;
  }
}

function transform(real, imaginary, inverse) {
  const n = real?.length;
  if (!Number.isSafeInteger(n) || n < 1 || (imaginary !== undefined && imaginary?.length !== n)) {
    throw new RangeError("Expected matching, nonempty sample arrays");
  }
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const r = real[k], s = imaginary === undefined ? 0 : imaginary[k];
    if (!Number.isFinite(r) || !Number.isFinite(s)) throw new RangeError("Non-finite sample");
    re[k] = r; im[k] = inverse ? -s : s;
  }
  if ((n & (n - 1)) === 0) radix2(re, im, false);
  else bluestein(re, im);
  if (inverse) {
    for (let k = 0; k < n; k++) {
      re[k] /= n; im[k] /= -n;
    }
  }
  return {re, im};
}

export function fft(re, im) { return transform(re, im, false); }
export function ifft(re, im) { return transform(re, im, true); }
