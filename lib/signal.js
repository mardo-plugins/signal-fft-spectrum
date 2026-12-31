import { sin, cos } from "./math.js";
import { ifft } from "./fft.js";
import { analyze } from "./spectrum.js";
import { biquad, fir, sweep, filterSamples } from "./filters.js";

const tones = ["sine", "cosine", "square", "sawtooth", "triangle", "chirp", "impulse"];
const limit = 8192;

function number(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)
      || !Number.isFinite(Number(value))) throw new RangeError("Expected a finite decimal number");
  return Number(value);
}

function count(args, min, max = min) {
  if (args.length < min || args.length > max) throw new RangeError("Wrong number of arguments");
}

function list(text) {
  let data;
  if (text.startsWith("[")) {
    try { data = JSON.parse(text); } catch { throw new RangeError("Malformed sample array"); }
    if (!Array.isArray(data) || !data.every(Number.isFinite)) throw new RangeError("Use a flat numeric array");
  } else data = text.split(",").map(x => number(x.trim()));
  count(data, 1, limit);
  return data;
}

function design(spec, rate) {
  const [kind, type, ...args] = spec;
  if (kind === "biquad") {
    count(args, 1, 3);
    if (args.length === 3 && !["peaking", "lowshelf", "highshelf"].includes(type)) {
      throw new RangeError("Only peaking and shelf filters take a gain");
    }
    return biquad(type, rate, ...args.map(number));
  }
  const dual = type === "bandpass" || type === "bandstop";
  count(args, dual ? 3 : 2, dual ? 4 : 3);
  const taps = number(args[dual ? 2 : 1]);
  if (taps > 255) throw new RangeError("Use at most 255 taps in a block");
  return fir(type, rate, number(args[0]), taps, args[dual ? 3 : 2], dual ? number(args[1]) : undefined);
}

export function parseSignal(source) {
  if (source.length > 131072) throw new RangeError("Block exceeds 128 KiB of text");
  const lines = source.split("\n");
  const options = {rate: 48000, window: "rectangular", tones: [], transform: "fft"};
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    const [key, ...args] = line.toLowerCase().split(/\s+/);
    try {
      if (tones.includes(key)) {
        const min = key === "chirp" ? 2 : 1;
        count(args, min, min + (key === "impulse" ? 1 : 2));
        if (options.tones.length >= 16) throw new RangeError("Use at most 16 tones");
        options.tones.push([key, ...args.map(number)]);
        continue;
      }
      const field = ["biquad", "fir"].includes(key) ? "filter" : key === "csv" ? "samples" : key;
      if (seen.has(field)) throw new RangeError("Duplicate directive");
      seen.add(field);
      if (key === "samples" || key === "imag") options[key] = list(line.slice(key.length).trim());
      else if (key === "csv") {
        count(args, 0);
        const samples = [], imag = [];
        let width = 0;
        while (++i < lines.length && lines[i].trim().toLowerCase() !== "end") {
          const row = lines[i].split(",").map(x => number(x.trim()));
          count(row, width || 1, width || 2);
          width = row.length;
          if (samples.length >= limit) throw new RangeError("Too many samples");
          samples.push(row[0]);
          if (width === 2) imag.push(row[1]);
        }
        if (!samples.length || i === lines.length) throw new RangeError("Expected CSV rows and end");
        options.samples = samples;
        if (width === 2) {
          if (seen.has("imag")) throw new RangeError("Duplicate imaginary samples");
          seen.add("imag");
          options.imag = imag;
        }
      } else if (key === "biquad" || key === "fir") options.filter = [key, ...args];
      else if (["size", "rate", "fundamental"].includes(key)) {
        count(args, 1);
        options[key] = number(args[0]);
      } else if (["window", "view", "transform"].includes(key)) {
        count(args, 1);
        options[key] = args[0];
      } else throw new RangeError("Unknown signal directive");
    } catch (error) { throw new RangeError("Line " + (i + 1) + " · " + error.message); }
  }
  const n = options.size ?? options.samples?.length ?? options.imag?.length ?? 1024;
  if (!Number.isInteger(n) || n < 1 || n > limit) throw new RangeError("Size must be 1–8192");
  if (options.rate < 0.001 || options.rate > 1e9) throw new RangeError("Rate must be 0.001–10⁹ Hz");
  for (const data of [options.samples, options.imag]) {
    if (data && (data.length !== n || data.some(x => Math.abs(x) > 1e9))) {
      throw new RangeError("Match sample lengths and keep values within ±10⁹");
    }
  }
  if (!["fft", "ifft"].includes(options.transform)) throw new RangeError("Choose fft or ifft");
  if (options.filter) options.filter = design(options.filter, options.rate);
  const input = options.tones.length || options.samples || options.imag;
  options.view ??= !input && options.filter ? "bode" : options.transform === "ifft" ? "waveform" : "spectrum";
  if (!["spectrum", "waveform", "bode"].includes(options.view)) throw new RangeError("Invalid view");
  if (options.view === "bode" && !options.filter) throw new RangeError("Bode needs a filter");
  if (!input && options.view !== "bode") throw new RangeError("Add a tone or samples");
  if (options.transform === "ifft" && (!input || options.tones.length || options.view !== "waveform"
      || options.window !== "rectangular" || options.fundamental !== undefined)) {
    throw new RangeError("Use raw bins, a rectangular window and waveform for IFFT");
  }
  options.size = n;
  return options;
}

export function synthesize(options) {
  const {size, rate, tones: parts} = options;
  const re = new Float64Array(options.samples ?? size);
  const im = options.imag ? new Float64Array(options.imag) : undefined;
  for (const [type, f, ...params] of parts) {
    const end = type === "chirp" ? params.shift() : f;
    const [amplitude = 1, phase = 0] = params;
    if (Math.abs(amplitude) > 1e9) throw new RangeError("Amplitude exceeds ±10⁹");
    if (type === "impulse") {
      if (!Number.isInteger(f) || f < 0 || f >= size) throw new RangeError("Impulse index out of range");
      re[f] += amplitude;
      continue;
    }
    if (f < 0 || end < 0 || Math.max(f, end) > rate / 2) throw new RangeError("Tone outside [0, Nyquist]");
    for (let i = 0; i < size; i++) {
      const turns = ((f + (end - f) * i / (2 * size)) * i / rate + (phase % 360) / 360);
      const cycle = turns - Math.floor(turns);
      let value;
      switch (type) {
        case "cosine": value = cycle === 0.25 || cycle === 0.75 ? 0 : cos(2 * Math.PI * cycle); break;
        case "square": value = cycle < 0.5 ? 1 : -1; break;
        case "sawtooth": value = 2 * cycle - 1; break;
        case "triangle": value = 1 - 4 * Math.abs(cycle - 0.5); break;
        default: value = cycle === 0.5 ? 0 : sin(2 * Math.PI * cycle);
      }
      re[i] += amplitude * value;
    }
  }
  return options.transform === "ifft" ? ifft(re, im) : {re, im};
}

export function runSignal(source) {
  const options = parseSignal(source);
  const {filter, rate, view, size} = options;
  const input = synthesize(options);
  const output = filter && filter.stable ? {
    re: filterSamples(filter, input.re),
    im: input.im && filterSamples(filter, input.im)
  } : input;
  if (filter && !filter.stable && view !== "bode") throw new RangeError("Filter is unstable");
  const spectrum = view === "spectrum"
    ? analyze(output.re, output.im, rate, options.window, options.fundamental) : null;
  const bode = view === "bode" ? sweep(filter) : null;
  return {size, rate, view, filter, input, output, spectrum, bode, transform: options.transform};
}
