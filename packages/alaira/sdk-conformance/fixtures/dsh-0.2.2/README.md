# DSH SDK container fixture

This fixture packages the published DSH 0.2.2-rc.3 runtime with a deterministic model adapter. It tests the SDK and patch ordering inside the Alaira Docker session; it does not run a model or establish candidate admission or complete cost accounting.

Build from this directory with `docker build --tag alaira-dsh-sdk-real:0.2.2-rc.3 .`. The base image is fixed by digest and `npm ci` uses the committed lockfile without lifecycle scripts. The first build needs access to the package registry; evaluation containers are network-disabled.

To run the core's opt-in tests on Windows, set `ALAIRA_EVAL_DOCKER` to the absolute Docker executable path and set `ALAIRA_REAL_DSH_DOCKER_IMAGE` to the image ID from `docker image inspect alaira-dsh-sdk-real:0.2.2-rc.3 --format '{{.Id}}'`. From `alaira-core`, run `node --experimental-transform-types --no-warnings --test test/hosts/dsh-sdk-docker.test.ts` with Node 24 or later. The simulated-runtime cases additionally require `ALAIRA_SDK_DOCKER_IMAGE`.
