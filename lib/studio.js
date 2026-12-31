import { runSignal } from "./signal.js";
import { spectrumSVG, waveformSVG, bodeSVG } from "./charts.js";

function num(x) {
  if (x === null) return "undefined";
  if (typeof x !== "number") return String(x);
  return String(Math.abs(x) < 1e-14 ? 0 : Number(x.toPrecision(10)));
}

function report(result) {
  const {rate, size, filter, spectrum, bode, input, output, transform} = result;
  const lines = [];
  const row = (...values) => lines.push(values.map(num).join("\t"));
  row("rate_Hz", rate);
  if (filter) {
    row("filter", filter.kind, filter.type);
    // Preserve the actual coefficients and pole precision near DC and Nyquist.
    row("stable", filter.stable, "max_pole_radius", String(filter.radius));
    row("b", ...filter.b.map(String));
    row("a", ...filter.a.map(String));
    if (filter.kind === "biquad") {
      for (const p of filter.poles) row("pole", String(p.re), String(p.im));
      for (const z of filter.zeros) row("zero", String(z.re), String(z.im));
    }
  }
  if (bode) {
    const keys = ["frequency", "re", "im", "magnitude", "db", "phase", "phaseDegrees", "unwrappedDegrees", "groupDelay"];
    row(...keys);
    for (const b of bode) row(...keys.map(k => k === "db" ? Number(b.db.toFixed(8)) : b[k]));
  } else if (spectrum) {
    const s = spectrum;
    row("N", size, "bin_Hz", s.df, "window", s.window, "coherent_gain", s.gain, "ENBW_bins", s.enbw, "ENBW_Hz", s.enbwHz);
    if (s.metrics) for (const [key, value] of Object.entries(s.metrics)) row(key, value);
    for (const p of s.peaks.slice(0, 8)) row("peak_Hz", p.frequency, "bin_dBFS", p.dbfs);
    const keys = ["index", "frequency", "re", "im", "linear", "dbfs", "phase", "phaseDegrees",
      "unwrapped", "unwrappedDegrees", "psd", "power"];
    row(...keys);
    // Report the same relative floor as the plot, including the unscaled
    // real/imaginary components. Keep the raw complex arrays untouched.
    const threshold = s.floor * size * Math.abs(s.gain);
    for (const b of s.bins) {
      const re = Math.abs(b.re) < threshold ? 0 : b.re;
      const im = Math.abs(b.im) < threshold ? 0 : b.im;
      const hidden = b.linear <= s.floor;
      row(b.index, b.frequency, re, im, hidden ? 0 : b.linear, b.dbfs, b.phase,
        b.phaseDegrees, b.unwrapped, b.unwrappedDegrees, hidden ? 0 : b.psd, hidden ? 0 : b.power);
    }
    if (!s.complex) row("negative_bins", "conjugate symmetric");
  } else {
    row("transform", transform === "ifft" ? "inverse" : "time");
    row("index", "seconds", "input_re", "input_im", "output_re", "output_im");
    for (let i = 0; i < size; i++) row(i, i / rate, input.re[i], input.im?.[i] ?? 0, output.re[i], output.im?.[i] ?? 0);
  }
  return lines.join("\n");
}

export function study(source) {
  const result = runSignal(source);
  const {spectrum, bode, filter, size, rate} = result;
  let svg, note;
  if (spectrum) {
    svg = spectrumSVG(spectrum);
    const p = spectrum.peaks[0];
    note = (p ? num(p.frequency) + " Hz at " + num(p.dbfs) + " dBFS" : "No AC peak") +
      " · coherent gain " + num(spectrum.gain) + " · ENBW " + num(spectrum.enbwHz) + " Hz";
  } else if (bode) {
    svg = bodeSVG(filter, bode);
    note = filter.type + " · " + (filter.kind === "fir" ? filter.b.length + " taps" : "second order") +
      " · " + bode.length + " log-spaced points";
  } else {
    svg = waveformSVG(result);
    note = size + " samples at " + rate + " Hz" + (filter ? " · " + filter.type : "");
  }
  return {svg, note, report: () => report(result)};
}
