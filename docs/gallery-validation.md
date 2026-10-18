# Gallery implementation validation

Validated locally on 2026-10-19 using macOS, Node 24.19.0, Next.js 16.2.2 production static export, Sharp 0.34.5, and Chromium 155 through agent-browser. GitHub Actions uses Node 22 and has not been run for these unpushed changes.

## Passed

- Converted 328 source media files to staged LFS pointers. Compared every working-tree file against its pre-conversion HEAD bytes and its staged SHA-256 LFS OID: all identical. No history rewrite.
- Created an isolated local Git snapshot and a separate fresh clone. The build correctly rejected unresolved pointers. After repository-local LFS setup and `git lfs pull` from the local source repository, all 328 files were retrieved and verified. This validates the local LFS workflow, not GitHub quota/authentication or remote uploads.
- Immutable Yarn install and production build in the isolated clone completed. Export verification matched every source media file byte-for-byte and decoded all nine Gallery variants with their expected widths. Existing dependency peer warnings remain; the build required network access for the existing Google Font.
- Generator test covers EXIF orientation, small-source size capping, valid WebP widths, embedded previews, repeatability, source-change URL invalidation, removal of obsolete generated variants, unresolved blog LFS pointers, and missing Gallery sources.
- Modified-code ESLint, Prettier check, TypeScript via production build, and Git whitespace checks passed.
- Image-base URL checks passed for same-origin paths, a custom HTTPS host, invalid configuration, and a missing source manifest entry.
- Chromium checks passed for first navigation and warm reload, viewport/DPR selection, no original requests before opening, opening/navigation/closing, full-image failure and Retry, thumbnail failure with original-image access, album filtering, keyboard focus restoration, Tab/Shift+Tab wrapping, synthetic touch swipe, and reduced-motion styles.
- Grid column counts matched 1/2/3/4/5 at 390/800/1280/2600/3400 CSS px. Hover entry/exit did not change card wrapper positions or dimensions.
- Desktop and high-DPR mobile screenshots were inspected. Images and captions render inside stable card bounds. Fine-grained photographic quality approval remains part of the owner's deployed review.

## Image payload results

These are image body sizes for the three current photographs, not LCP predictions:

| Candidate set                 | Total bytes |       Reduction versus original JPEGs |
| ----------------------------- | ----------: | ------------------------------------: |
| Original JPEGs                |   6,636,106 |                                     — |
| 480px WebP                    |      88,764 |                                 98.7% |
| 800px WebP                    |     235,292 |                                 96.5% |
| 1200px WebP                   |     481,794 |                                 92.7% |
| All generated variants stored |     805,850 | ~12.1% extra deployment image storage |

At 1280px/DPR 1 the browser selected 480px variants; at 390px/DPR 3 it selected 1200px variants. Initial original-image requests were zero. A local desktop sample recorded CLS 0; this is not a substitute for the deployed measurement matrix.

During automation, a background tab suspended CSS animations at time zero. Foregrounding the dedicated test browser resolved this test condition. Cached-image state is handled, and thumbnail visibility now uses native rendering before hydration; fades are an enhancement. Keep performance test tabs foregrounded.

## Pending deployment validation

No source commit, remote LFS upload, push, PR, or production deployment was performed. The user's running development service was not restarted. The unrelated untracked article was not included in the isolated build.

Before closing issue #4:

1. Check the account's available LFS storage/download allowance, commit the complete implementation and media conversion together, and push normally so the LFS hook uploads objects.
2. Confirm the actual GitHub Actions checkout/build passes and the published Gallery and representative blog PNG/JPEG/GIF/MP4 URLs contain real media.
3. Run the cold/warm desktop/mobile throttled matrix in `gallery-images.md`, with three runs per condition, and compare first useful photo, LCP/CLS, network and decode/paint costs against a comparable pre-change baseline. Localhost timings do not establish deployed speed gains.
4. Complete Safari/physical-mobile hover, focus, layout and swipe checks, and photographic quality review. Safari was not exercised in this local Chromium session.
