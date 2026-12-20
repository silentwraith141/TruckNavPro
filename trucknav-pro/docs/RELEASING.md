# Making a new release

The full step-by-step guide is in **TruckNavPro-GitHub-Guide.md**, which comes with each release (outside the zips).
The short version:

1. Each release comes as one zip: **TruckNavPro-<version>-GitHub-source.zip** (this repository's files). The repository is
   the whole app: players download GitHub's own **Source code (zip)** from the release and install or update from it.
2. Replace this repository's files with the contents of the source zip, then commit and push in **GitHub Desktop**.
3. On github.com: **Releases → Draft a new release**, tag **v<version>** (for example `v2.13.0`), paste the newest part of
   `RELEASE_NOTES.md`, and click **Publish release** (no files need attaching).

The app's "Tell me about updates" reads the newest release's tag and offers a `.zip` attached to it, or else the release's
**Source code (zip)**, so the tag must start with `v`. Keep the repository name `trucknav-pro`.
