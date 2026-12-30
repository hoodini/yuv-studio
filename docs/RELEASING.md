# Versions and release notes

One list, `shared/guide.ts`, says what the studio can do and what changed. The window in the studio (side menu, "Guide and what's new") and `docs/FEATURES.md`, `docs/FEATURES.he.md` and `docs/RELEASE_NOTES.he.md` come from it.

## With every change a person can notice

1. In `shared/guide.ts`: add or fix the feature (name, what it does, where to press, its state), in Hebrew and English. A state is honest: `ready` only when it was tried from end to end.
2. `npm run guide`, then `npm run test:guide`. The test fails when a menu entry is not in the guide, a name changed, or a document is old.

## With every version

1. Choose the number: the middle one grows when something is added (0.11.0 to 0.12.0), the last one when things were only fixed (0.11.0 to 0.11.1). **1.0.0 is the launch.**
2. Put it at the top of `RELEASES` in `shared/guide.ts`, in `package.json` and `package-lock.json`, and as a heading in `CHANGELOG.md`.
3. `npm run guide`, all tests, build, commit, and a tag: `git tag -a v0.12.0 -m "..."`.
4. A GitHub release is published by the owner's decision only.

People's studios update from here: a git clone reads the `v*` tags of the repository, a ZIP reads the latest GitHub Release. What they see before updating is `docs/releases.json`, written by `npm run guide`. So a tag that is pushed to the public repository is offered to everyone.
