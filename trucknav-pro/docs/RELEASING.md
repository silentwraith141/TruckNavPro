# Making a new release

The full step-by-step guide is in **TruckNavPro-GitHub-Guide.md**, which comes with each release (outside the zips).
The short version:

1. Each release comes as two zips: **TruckNavPro-<version>.zip** (the app) and **TruckNavPro-<version>-GitHub-source.zip**
   (this repository's files).
2. Replace this repository's files with the contents of the source zip, then commit and push in **GitHub Desktop**.
3. On github.com: **Releases → Draft a new release**, tag **v<version>** (for example `v2.13.0`), paste the newest part of
   `RELEASE_NOTES.md`, attach **only** the app zip, and click **Publish release**.

The app's "Tell me about updates" reads the newest release's tag and offers the first `.zip` attached to it, so the tag
must start with `v` and the app zip must be the only zip attached. Keep the repository name `trucknav-pro`.
