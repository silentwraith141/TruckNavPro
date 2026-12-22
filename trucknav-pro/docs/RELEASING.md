# Making a new release

Releases publish themselves (since 2.18.1, `.github/workflows/release.yml`):

1. Put the new number in `trucknav-pro/version.json` (and `PAGE_VER` in `web/app.js`).
2. Add a `## New in <version>` section at the top of `trucknav-pro/RELEASE_NOTES.md`, above the last one.
3. Play the saved drives through the new code: `node tests/drivecheck.mjs --data <maps folder>` (needs built maps; it takes
   seconds). It compares reroutes, the blue line's side of the road, turns behind you, the hitch helper and more with the last
   good result. When all are fine it writes `tests/drivecheck.json`. Without it, or after a later change to the code, GitHub
   makes no release. A new drive that showed a problem goes into `tests/drives`, so the problem stays fixed.
4. Commit and push to `main`. GitHub runs the tests; if they pass it makes the tag `v<version>` and the release with those notes.

Pushing without a new version number publishes nothing. If a test fails, no release is made: see the **Actions** tab.

The app's "Tell me about updates" reads the newest release of the repository named in `version.json` (`repo`), so change that
too if the repository is ever renamed. Players download the release's own **Source code (zip)**.
