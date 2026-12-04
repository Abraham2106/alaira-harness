# QVAC readiness

The local engine status previously reported a false failure: the adapter allowed 15000 ms for native worker startup and hardware discovery. A cold SDK probe on this Windows machine completed successfully in 16845 ms; the same probe through the adapter completed in 19270 ms after the change.

The plugin now requires `qvacProbeTimeoutMs` (1000–300000 ms). The deployment supplies 60000 ms. Concurrent health checks share the existing cached promise; only a successful native RPC marks the engine available. Runtime imports alone do not mark it ready.

Validation on 2026-10-24:

- `node node_modules/vitest/vitest.mjs run packages/host/local-models/tests/qvac-adapter.spec.ts`: 6 tests passed. The cold-start regression allows a real-time equivalent of 16845 ms; another test verifies the configured deadline still rejects a stalled worker. Vitest required host execution because the sandbox denied a temporary cache rename.
- `node node_modules/typescript/bin/tsc -p packages/host/local-models/tsconfig.json --noEmit`: passed.
- `.runtime/qvac-adapter-smoke.mts`: native worker probe passed in 19270 ms; native inference streamed 12 text deltas and finished with `max-tokens`. The test model is the existing 1.2 MB TinyStories GGUF; this does not certify instruct models or tool calling.

The first rebuilt profile still failed the SDK's internal 30000 ms handshake despite the longer adapter deadline. Additional probes with the exact Node 24.22.1 binary, hidden Start-Process launch, redirected stdio and workspace working directory passed in 14751 ms; the same launch with all server environment settings passed in 7676 ms. The snapshot now starts worker health checks in the background and returns `pending:true` immediately so the library/catalogue are usable while readiness is unresolved. Nested SDK startup causes are retained for diagnosis. After rebuilding the owning package and restarting the actual web profile (PID 29256), the parent verified the live browser showed QVAC `Available` and one registered model. Snapshot rendering completed within a few seconds; health changed to available afterward. CPU contention during compilation is a possible explanation for the earlier SDK timeout, but was not established as its cause. No speculative worker-spawn changes were made.

The final focused adapter/probe run passed 6/6 tests using workspace TEMP/TMP. Existing tests verify shared probe identity, successful delayed cold startup, configured deadline failure and native stream cleanup. Background pending status was validated through the actual web profile; no new product abstraction was introduced solely for testing.

Ollama installation was not invoked. Telemetry settings were not changed; executable packaging remains paused.

Multipart GGUF remains incomplete: the download owner explicitly refuses filenames ending in `-00001-of-000NN.gguf`, so incomplete shard groups are never registered as usable models. A future implementation must download, hash, resume and remove each shard as a group and load the first shard only after the full set is verified. The README states this limitation; this handoff does not claim multipart support.
