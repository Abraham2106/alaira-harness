/** Gate versions stamped on ledger rows and verification marks, and which of them a reader still accepts. */

/** Written when no opt-in field is configured; existing campaigns keep it, so their bytes and digests do not change. */
export const GATE_VERSION = 'gamma-3'

/**
 * Opt-in version, written when `kappa` or `alpha` is configured. R1 may also accept a candidate that is simpler or
 * cheaper at equal pass rates, a gain may need an exact paired test, and R3 is anchored to the first baseline's cost.
 */
export const GATE_VERSION_GAMMA_4 = 'gamma-4'

export type GateVersion = typeof GATE_VERSION | typeof GATE_VERSION_GAMMA_4

/** Versions whose marks and rows still bind a profile; anything older is legacy and cannot be replayed. */
export const READABLE_GATE_VERSIONS: readonly GateVersion[] = Object.freeze([GATE_VERSION, GATE_VERSION_GAMMA_4])

export function isReadableGateVersion(value: unknown): value is GateVersion {
  return value === GATE_VERSION || value === GATE_VERSION_GAMMA_4
}

/** The version a configuration writes: any opt-in field selects gamma-4. */
export function gateVersionFor(config: { readonly kappa?: number; readonly alpha?: number }): GateVersion {
  return config.kappa === undefined && config.alpha === undefined ? GATE_VERSION : GATE_VERSION_GAMMA_4
}
