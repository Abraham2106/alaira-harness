/** Gate versions stamped on ledger rows and verification marks, and which of them a reader still accepts. */
/** Written when no opt-in field is configured; existing campaigns keep it, so their bytes and digests do not change. */
export declare const GATE_VERSION = "gamma-3";
/**
 * Opt-in version, written when `kappa` or `alpha` is configured. R1 may also accept a candidate that is simpler or
 * cheaper at equal pass rates, a gain may need an exact paired test, and R3 is anchored to the first baseline's cost.
 */
export declare const GATE_VERSION_GAMMA_4 = "gamma-4";
export type GateVersion = typeof GATE_VERSION | typeof GATE_VERSION_GAMMA_4;
/** Versions whose marks and rows still bind a profile; anything older is legacy and cannot be replayed. */
export declare const READABLE_GATE_VERSIONS: readonly GateVersion[];
export declare function isReadableGateVersion(value: unknown): value is GateVersion;
/** The version a configuration writes: any opt-in field selects gamma-4. */
export declare function gateVersionFor(config: {
    readonly kappa?: number;
    readonly alpha?: number;
}): GateVersion;
