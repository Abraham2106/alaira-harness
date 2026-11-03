# Public repository boundary

English | [中文](publication.zh.md)

The Git root is the application source repository, not its parent working directory. Publish source, dependency manifests and lockfiles, generic fixtures, licenses, documentation and packaging sources. Release installers separately. Do not copy a development computer's data tree into Git.

| Local material | Public treatment |
| --- | --- |
| Harness homes and profile settings | Keep private; use the generic product patch as the public example |
| Model weights, downloads and native runtime caches | Keep outside Git; document acquisition and licenses |
| Sessions, local workspaces, prompts and attachments | Keep private; create synthetic fixtures when needed |
| Build payloads, executables, logs and reports containing absolute paths | Keep private or review and sanitize a release-specific report |
| Planning transcripts, handoffs and machine-specific evidence | Keep private; extract useful architecture and contributor guidance |

`.gitignore` does not remove tracked data or erase history. Before the first push, review tracked/untracked files, all outgoing commits and author metadata for unintended personal information. Review the proposed staged changes before committing; do not blindly stage the entire parent directory. Preserve inherited authorship and licensing. If private content is found in an Alaira commit, resolve it before publication; do not rewrite upstream history as a cleanup shortcut. Rotate exposed credentials if any are discovered, without printing them in review reports.

Scan for home paths, device UUIDs, account identifiers, tokens, credential files and private endpoints. Inspect hits in context: synthetic fixtures and public upstream URLs are not automatically secrets. A filename scan alone cannot certify privacy. Binary assets, archives and historical blobs require their own review. No secret scanner can prove the absence of all personal information.

Keep permissions, GPU selection and user-picked models in local configuration. Public defaults must not carry the development machine's choices. Telemetry and session upload remain disabled in the public product patch. Online catalog requests and explicit model/runtime downloads are distinct from inference or telemetry; document their destinations and data use.

Before release, validate the clone/build instructions in an isolated directory without the original development home's configuration. Preserve a record of the actual build and privacy review scope, including anything not checked. Publishing, pushing and producing an EXE are separate actions from repository preparation.
