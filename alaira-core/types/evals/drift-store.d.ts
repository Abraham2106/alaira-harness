import type { DriftPoint, DriftSeries } from './drift.ts';
export declare class SqliteDriftStore {
    private readonly db;
    constructor(path: string);
    private transaction;
    put(point: DriftPoint, evidenceDigest: string): boolean;
    list(series: DriftSeries): readonly DriftPoint[];
    close(): void;
}
