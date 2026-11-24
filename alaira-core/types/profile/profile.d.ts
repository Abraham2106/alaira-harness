import type { HarnessProfile, SurfaceManifest } from './types.ts';
/** Parse profile version 1 from host-read JSON; invalid input throws without defaults.
 * @param value Untrusted profile object from the host.
 */
export declare function loadHarnessProfile(value: unknown): HarnessProfile;
/** Load profile and attach canonical manifest digest. */
export declare function loadSurfaceManifest(value: unknown): SurfaceManifest;
