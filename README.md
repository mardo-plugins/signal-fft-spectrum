# FFT Spectrum Studio

Measure distortion and design filters directly in Markdown. FFTs, filters and SVG rendering run locally in Mardo 1.2.8+.

```sh
mardo plugin install mardo.signal-fft-spectrum
```

For a local checkout, run `mardo plugin install ./signal-fft-spectrum` from its parent directory.

## Measure distortion

Paste this fence into a Markdown document. The third and fifth harmonics contribute **5.099% THD**. The unrelated 2120 Hz tone gives **60 dB SNR**.

```signal
rate 8192
size 2048
window Hann
sine 128 0.8
sine 384 0.04
cosine 640 0.008
cosine 2120 0.0008
```

![Hann spectrum with four measured peaks and distortion readings](screenshots/spectrum.png)

Both `signal` and `dsp` fences work. In **View → Command Palette**, search **FFT Spectrum Studio** and choose **Inspect block**, **Copy SVG** or **Copy numerical report**. Put the caret in the target fence if there are several. Reports use tab-separated columns. The only permission is `clipboard`, used for explicit copies. No default keys, network access or document edits.

## Design and apply a filter

```dsp
rate 1000
size 97
chirp 10 130 0.8
impulse 13 2
biquad lowpass 150
view waveform
```

Switch to `view spectrum` to measure the filtered result or `view bode` to see the transfer function. A filter by itself opens the Bode view.

```signal
rate 48000
fir bandstop 3000 4000 61 Hann
```

| Directive | Meaning |
| --- | --- |
| `rate Hz`, `size N` | Defaults to 48000 Hz and 1024 points. Imported arrays set the length when size is omitted. |
| `sine f [amp [deg]]` | Also `cosine`, `square`, `sawtooth`, `triangle`. Frequencies in Hz, unit amplitude and zero phase by default. Tones add. |
| `chirp start end [amp [deg]]`, `impulse index [amp]` | Linear sweep over N/rate seconds, or a zero-based sample impulse. |
| `samples [1,0,-1,0]`, `imag 0,1,0,-1` | Flat JSON arrays or comma-separated numbers. For one or two columns, write `csv`, rows of `real[,imag]`, then `end` on its own line. |
| `transform fft`, `transform ifft` | Forward spectrum by default. For inverse, supply raw complex bins in FFT order and use the waveform view. |
| `window name` | Rectangular (default), Hann, Hamming, Blackman, Blackman-Harris or Flat-Top. Periodic for spectra. |
| `fundamental Hz` | Select a real-signal fundamental explicitly. Otherwise the strongest non-DC peak wins. |
| `biquad type f [Q [gainDb]]` | RBJ lowpass, highpass, unity-peak bandpass, notch, peaking, lowshelf or highshelf. Q defaults to 1/√2. Shelves take slope in (0,1] instead of Q. Gain applies to peaking and shelves. |
| `fir type f [upper] taps [window]` | Windowed sinc with an odd 3–255 taps. Lowpass and highpass take one edge. Bandpass and bandstop take two. Symmetric Hamming by default. |

For example, invert a four-bin spectrum with `samples [0,4,0,0]` and `transform ifft` on separate lines. The result is 1, i, −1, −i. Start comment lines with `#`.

## Reading the report

- [Complex transforms](lib/fft.js) accept split real and imaginary arrays. Forward uses a negative exponent. Inverse divides by N. Radix-2 and Bluestein both run in O(N log N) for positive lengths, including primes.
- Real spectra double interior amplitudes and powers. Complex spectra keep both signs in FFT order. The plot uses absolute frequency on a log axis. DC stays in the report. 0 dBFS means unit peak amplitude.
- Amplitude divides by the window sum. PSD uses `|X|² / (rate × Σw²)` before one-sided scaling. ENBW in bins is `N × Σw² / (Σw)²`. Phase is available in radians and degrees, wrapped and unwrapped. Bins 240 dB below peak use zero phase. Reports round display values and suppress numerical residue.
- Peak frequency uses a three-bin log-magnitude parabola before one-sided scaling. The level is the measured bin level. THD is the RMS ratio for harmonics 2–10 through Nyquist. SNR excludes those harmonics and DC. SINAD includes distortion. Each band uses the window’s coherent main lobe. Silence and constant signals have no distortion reading. Use separated, bin-centered tones for precise ratios. Off-bin leakage, unresolved tones and aliasing affect estimates.
- Cutoffs must lie strictly between zero and Nyquist. Bode data evaluates the transfer function at 384 frequencies and extends the sweep to include low cutoffs. Group delay is in samples and undefined at a null. Symmetric FIR filters have a delay of (taps − 1)/2 samples away from nulls.
- The report includes coefficients, biquad poles and zeros, and the largest pole radius. Biquads use a factored response and a state-variable implementation to preserve precision near DC and Nyquist, where direct evaluation of the expanded coefficients can lose precision. Time-domain filters start from rest. A radius of 1 or higher blocks filtering.

## Limits and checks

For Mardo’s worker budget, each fence accepts 1–8192 points, up to 16 tones, one filter and 131072 UTF-16 units. The numerical transform library has no editor length limit. The first eight matching fences get inline previews, one per turn. Turn previews off in plugin settings or use the commands on any fence, including in Source Code mode.

Run `npm test` for the three standalone Node suites. On macOS, `bash test/verify.sh` runs each from both directories in Node and Apple JSC, compares serialized charts and reports, and checks every SVG with `xmllint --noout --nonet`. Includes 684 seeded trials and timed batches of 64 complex 4096-point FFTs, 50 Bode sweeps and 50 SVGs. No package installation required.

MIT © 2026 Floof Logic LLC.
