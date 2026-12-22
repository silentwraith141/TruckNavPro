# Making a new release

Releases publish themselves (since 2.18.1, `.github/workflows/release.yml`):

1. Put the new number in `trucknav-pro/version.json` (and `PAGE_VER` in `web/app.js`).
2. Add a `## New in <version>` section at the top of `trucknav-pro/RELEASE_NOTES.md`, above the last one.
3. Commit and push to `main`. GitHub runs the tests; if they pass it makes the tag `v<version>` and the release with those notes.

Pushing without a new version number publishes nothing. If a test fails, no release is made: see the **Actions** tab.

The app's "Tell me about updates" reads the newest release of the repository named in `version.json` (`repo`), so change that
too if the repository is ever renamed. Players download the release's own **Source code (zip)**.
