# Gallery images and source-media storage

Source media under `public/static/gallery` and `public/static/images/blog` uses Git LFS. Gallery thumbnails are generated before development/build and are never committed. Blog URLs and original media bytes are unchanged.

## Local setup

Install Git LFS (`brew install git-lfs` on macOS), then run:

```sh
yarn install
yarn setup:lfs
git lfs pull
yarn dev
```

`yarn setup:lfs` configures repository-local filters and Husky without overwriting its hook wrappers. Run it explicitly after dependency installation (Yarn 3 does not automatically run `prepare`). Husky's tracked pre-push hook uploads LFS objects; do not bypass it when pushing new media. The initial conversion uses a new commit and does not rewrite historical Git blobs. LFS controls future Git binary growth, not total cloud storage or Pages size. Each changed LFS version consumes storage and CI downloads consume the owner's LFS bandwidth. Check account usage/budgets before pushing/deploying; no billing settings are changed by this project.

Add originals under the appropriate source directory. Add Gallery metadata to `data/galleryData.ts`, then run `yarn gallery:generate`. Rerun this command after replacing media while a dev server is already running. `start`, `dev`, `build` and `analyze` generate automatically at startup. Source files that are missing, empty, unresolved LFS pointers or undecodable Gallery images fail the build.

## Image pipeline

Sharp 0.34.5 generates 480/800/1200px WebP (quality 82), without enlarging small sources, and an embedded 24px preview. It corrects EXIF orientation. The generated manifest records actual dimensions and candidates keyed by source URL. File names hash source bytes, settings and encoder versions. Unchanged variants are reused. Ignored generated files live in `public/static/gallery/generated` and `lib/gallery/generated`; clean CI checkouts generate only current assets. After successful generation, obsolete hashed variants are removed from the local generated directory so local exports do not accumulate stale images.

Cards use standard `srcset`/`sizes`, not Next's runtime optimizer. Only the first displayed card is eager/high priority. Thumbnail visibility uses native image rendering and does not depend on hydration or a load event; optional fades enhance the already-visible image. A closed lightbox requests no full-size image. Opening it reuses the loaded thumbnail until the original is ready; errors expose a retry action. The image base URL is resolved on the server during build:

```sh
GALLERY_IMAGE_BASE_URL=https://images.example.com yarn build
```

Leave it unset for GitHub Pages. A future R2 upload must preserve `/static/gallery/...` object paths (including originals), upload images before the site, set content types/cache headers, and retain old hashed variants for cached pages/rollback. LFS can remain the source store. This change does not provision R2 or migrate hosting.

## CI and Pages

The workflow explicitly checks out LFS data, verifies sources, runs generation tests, builds, and validates exported media bytes plus thumbnail dimensions. PRs build only. Master pushes and master manual runs deploy `out/` through the existing Pages artifact workflow. LFS is used at build time; deployed images must be ordinary image files, never pointer text. Pages does not resolve LFS pointers. A successful clean CI checkout and first deployed URL check are required before considering this integration validated.

```sh
yarn test:gallery
yarn media:verify
yarn build
```

`yarn build` includes `node scripts/verify-media.mjs --export`. Serve `out/` using a static HTTP server for local production checks; `next start` is not the static-export preview server. Avoid production builds in the working directory of an active dev server; use an isolated checkout.

## Deployment acceptance checklist

Before deployment record the current production SHA and baseline. After pushing the reviewed commits to master, confirm Actions succeeds and inspect `/gallery` plus representative blog PNG/JPEG/GIF/MP4 URLs. Keep the previous commit available for rollback; do not close issue #4 until deployed checks pass.

- All source objects are uploaded to LFS; fresh checkout retrieves actual bytes. No pointer files occur in `out/` media.
- At desktop 1280px/DPR 1 and mobile 390px/DPR 3, confirm `currentSrc`, no original request before opening, successful lightbox loading, and first-use image bytes at least 85% below the old 6.64 MB baseline.
- Compare cold and warm caches, unthrottled and 1.6 Mbps/150ms latency/4x CPU. Use three runs per condition and medians; changing viewport alone does not clear caches. Record first useful photo, LCP, CLS, request timing, decode/paint work and lightbox wait. Keep pre/post conditions identical.
- Check DPR 2/3 and 1–5 columns, foliage/ridge detail and sunset gradients. Reject visible quality regressions rather than declaring compression acceptable from byte size alone.
- Test failed image requests, retry, rapid navigation, filtering, Escape/arrows/Tab, focus restoration, swipe, reduced motion, and Chromium/Safari hover/focus regressions against #3. Images should add no layout shifts.
- No LFS quota, Pages storage, or performance improvement is inferred solely from a successful build. Public-site measurements and account usage remain separate checks.
