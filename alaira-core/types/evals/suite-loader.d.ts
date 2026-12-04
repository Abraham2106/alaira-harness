import type { ProductSuite } from './types.ts';
type SuiteErrorCode = 'IO' | 'SYMLINK' | 'UNPAIRED' | 'MISMATCH' | 'SMOKE_SPLIT' | 'GROUP_LEAK' | 'REVIEW' | 'RUBRIC' | 'TASK' | 'SAMPLES' | 'UNATTAINABLE' | 'POLICY' | 'RESERVED_OVERLAP';
export declare class EvalSuiteError extends Error {
    readonly code: SuiteErrorCode;
    constructor(code: SuiteErrorCode, message: string, options?: ErrorOptions);
}
/** Load the product suite. Reserved definitions are read solely to compare identity and input hashes. */
export declare function loadProductSuite(directory: string, reservedDirectory: string): Promise<ProductSuite>;
export {};
