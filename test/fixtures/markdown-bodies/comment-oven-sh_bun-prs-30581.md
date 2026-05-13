## What

Fixes an out-of-bounds read in the JS lexer's `peek(n)` helper.

`peek(n)` is meant to return the next `n` codepoints without consuming them. It loops `n` times calling `nextCodepointSlice()` and summing the widths. However, `nextCodepointSlice()` takes `*const LexerType` and does **not** advance `it.current`, so every iteration reads the **same** codepoint and the summed width overshoots the buffer whenever:

- fewer than `n` bytes remain in the source, or
- the next codepoint is multi-byte.

`peek()` already has `defer it.current = original_i;`, which shows the intent was for `current` to advance inside the loop and be restored afterward. This PR adds `it.current = end_ix;` inside the loop so each iteration inspects the next codepoint.

The only caller is the `<!` handler, which does `peek(2)` to check for the legacy `<!--` HTML comment opener. So the minimal repro is:

```js
new Bun.Transpiler().transformSync("<!x"); // panic: index out of bounds: index 4, len 3
new Bun.Transpiler().transformSync("<!ñ"); // panic: index out of bounds: index 6, len 4
```

In debug/ASAN builds this panics with `index out of bounds`. In release builds it reads adjacent memory (deterministically segfaults when the source is placed against a guard page).

Found by Fuzzilli, fingerprint `dd7ff95b25f99a65` — the fuzzer passed `Bun.allocUnsafe(3)` (random uninitialized bytes) into `Transpiler.transform()`, which occasionally produces bytes starting with `<!`.

## Tests

- Added `<!x` and `<!ñ` cases to the existing guard-page fixture (`test/js/bun/transpiler/transpiler-truncated-utf8.test.ts`) so the over-read faults deterministically in release builds too — fails on current `main`, passes with the fix.
- Added behavioral assertions in `test/bundler/transpiler/transpiler.test.js` covering `<!x`, `<!ñ`, `<!`, a truncated 4-byte lead, and confirming `<!--` still triggers the legacy-HTML-comment error.