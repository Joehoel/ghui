## Repro

```js
new Intl.DateTimeFormat(undefined, { timeZone: "CET" });
// RangeError: invalid time zone: CET
```

Same failure for `CST6CDT`, `EET`, `EST5EDT`, `MET`, `MST7MDT`, `PST8PDT`, `WET`.

## Cause

These 8 identifiers are first-class `Zone`s in the IANA [`etcetera`](https://github.com/eggert/tz/blob/main/etcetera) file — not backward links. They are **primary** IANA time zone identifiers. ICU agrees (`isSystem=1`, `canonical(CET) = CET`, `iana(CET) = CET`, etc.).

But `isValidTimeZoneNameFromICUTimeZone` in `Source/JavaScriptCore/runtime/IntlObject.cpp` dropped every non-`/` zone name except `UTC`/`GMT`. These 8 therefore never entered `intlAvailableTimeZones()` (the primary list). They could not be found via the case-insensitive `intlAvailableTimeZoneIndex` either, because `toPrimaryIanaTimeZoneIdentifier("CET")` returns `"CET"` unchanged (no backward link) and `"CET"` is not in the primary table, so the index-building loop skips them. `intlAvailableNamedTimeZone` then returned `std::nullopt` and `IntlDateTimeFormat::initializeDateTimeFormat` threw the `RangeError`.

`EST`, `MST`, `HST` happened to work (but only through the index path) because ICU canonicalises them to `Etc/GMT+5`, `Etc/GMT+7`, `Etc/GMT+10`, all of which *are* primaries.

macOS was unaffected because it links against the system `libicucore`, which has a different canonical table.

## Fix

oven-sh/WebKit#227 whitelists the 8 names in `isValidTimeZoneNameFromICUTimeZone`, so they enter the primary table and are found by the direct binary search in both `intlResolveTimeZoneID` and `intlAvailableNamedTimeZone`. Case-insensitive lookups still normalise to the canonical casing (`cet` → `CET`), and the 8 zones now appear in `Intl.supportedValuesOf("timeZone")` (total 445 → 453).

Per test262 [`intl402/DateTimeFormat/timezone-case-insensitive.js`](https://github.com/tc39/test262/blob/main/test/intl402/DateTimeFormat/timezone-case-insensitive.js#L253-L257), each of these identifiers is expected to round-trip to itself through `resolvedOptions().timeZone`.

## Verification

```
$ bun bd test test/js/web/intl-datetimeformat.test.ts

 13 pass
 0 fail
 36 expect() calls
```

With `USE_SYSTEM_BUN=1` (pre-fix): 11 of 13 fail (`RangeError: invalid time zone: CET` etc.).

Fixes #30618