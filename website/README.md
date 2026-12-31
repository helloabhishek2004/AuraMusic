# AuraMusic website

This is the checked-in Vite source for the AuraMusic landing site. From the repository root, run `npm --prefix website run dev` for local development and `npm --prefix website run build` to produce `website/dist/`.

## Releases

The site follows [GitHub Releases](https://github.com/helloabhishek2004/AuraMusic/releases) by itself. Nothing has to be edited after a new release.

- When the site is built, `releases.mjs` writes the newest files into `src/lib/releases.json`, so they are in the HTML and the search metadata. If GitHub doesn't answer, the saved ones stay.
- In the browser, `src/lib/release.ts` asks GitHub again once for each visit. A new release shows without a new build.
- `src/lib/pick-releases.js` decides which file belongs to which device. Android releases have tags like `v5.0.2`, desktop releases like `desktop-v1.0.0`. Drafts and prereleases are ignored.
- Ubuntu, Linux and Mac say "Coming soon" until a desktop release has a file ending in `_amd64.deb`, `.AppImage` or `.dmg`. Then they become downloads.

## Pages

`src/lib/seo.ts` lists every page. `prerender.mjs` writes each as HTML, and `verify-site.mjs` stops the build if a link, title or download is wrong. The home and download pages also run in the browser. The guides don't need to. `public/llms.txt` must link every page.

`public/windows-app.webp` is a picture of the Windows app with demo music and the original covers in `public/showcase/`.

## Deploying

Vercel builds the site from `master` with the root `vercel.json`.
