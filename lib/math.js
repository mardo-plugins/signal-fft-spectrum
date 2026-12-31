// V8 and JavaScriptCore use different transcendental libraries. A one-ulp
// twiddle difference becomes visible in the phase of a deep spectral null.
// All internal angles are bounded (the longest FIR uses at most 32767π).
// Reduce to [-π/4, π/4] using a split π/2, then evaluate the sine/cosine
// Taylor polynomials. The next term in either series is below 3e-18.
const piOver2Hi = 1.5707963267341256;
const piOver2Lo = 6.077100506506192e-11;

function trig(angle, offset) {
  const nearest = Math.round(angle * (2 / Math.PI));
  const x = (angle - nearest * piOver2Hi) - nearest * piOver2Lo;
  const q = (nearest + offset) & 3, t = -x * x;
  let v;
  if (q & 1) {
    v = 1 / 20922789888000;
    v = 1 / 87178291200 + t * v;
    v = 1 / 479001600 + t * v;
    v = 1 / 3628800 + t * v;
    v = 1 / 40320 + t * v;
    v = 1 / 720 + t * v;
    v = 1 / 24 + t * v;
    v = 1 / 2 + t * v;
    v = 1 + t * v;
  } else {
    v = 1 / 355687428096000;
    v = 1 / 1307674368000 + t * v;
    v = 1 / 6227020800 + t * v;
    v = 1 / 39916800 + t * v;
    v = 1 / 362880 + t * v;
    v = 1 / 5040 + t * v;
    v = 1 / 120 + t * v;
    v = 1 / 6 + t * v;
    v = x + (x * t) * v;
  }
  return q & 2 ? -v : v;
}

export function sin(x) { return trig(x, 0); }
export function cos(x) { return trig(x, 1); }

// Split the exponent so the polynomial only sees |r| ≤ ln(2)/2.
export function power10(x) {
  const k = Math.round(x * Math.LOG2E * Math.LN10);
  const r = x * Math.LN10 - k * Math.LN2;
  let y = 1;
  for (let i = 16; i > 0; i--) y = 1 + r * y / i;
  return (2 ** k) * y;
}
