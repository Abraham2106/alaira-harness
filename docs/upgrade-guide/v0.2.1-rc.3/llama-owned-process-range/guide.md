---
kind: upgrade-guide
description: "llama.cpp rejects startup when its subprocess provider cannot supply an OS-owned process range."
---

# llama.cpp requires native process ownership

English | [中文](guide.zh.md)

## Change

llama.cpp previously allowed the subprocess provider's process-tree fallback. Its server now requests `requireOwnedRange: true`; a provider without native range support rejects before creating the target. Ordinary subprocess requests that omit this option retain their existing behavior. This requirement controls process ownership, not filesystem or network isolation.

## Migration

1. Keep `@deepseek-ai/dsh-subprocess-local` mounted in the profile that enables local models. Ensure its native Windows Job runner or Linux scope is available; SSH and process-tree fallback do not satisfy this requirement.
2. Restart the profile and load a local llama.cpp model. If native support is unavailable, resolve the provider's startup diagnostic rather than removing the requirement.
3. Unload the model and confirm the operation succeeds. A failed or uncertain range closure keeps ownership for retry; it does not confirm GPU memory release.
