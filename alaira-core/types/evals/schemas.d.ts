import { type FloorPolicy, type ProductCaseMeta, type Variant } from './types.ts';
export declare function parseCaseMeta(raw: unknown): ProductCaseMeta;
export declare function parsePolicy(raw: unknown): FloorPolicy;
export declare function parseVariant(raw: unknown): Variant;
