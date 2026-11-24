import type { KernelIntegritySpec } from './types.ts';
/**
 * Verify declared kernel/manifest files at startup (Invariante I1). Fails closed on any mismatch.
 * @param root Directory containing integrity paths (relative posix).
 * @param spec Declared file digests from the host manifest.
 */
export declare function verifyKernelIntegrity(root: string, spec: KernelIntegritySpec): Promise<void>;
/** SHA-256 of a regular, non-symlink file, read synchronously. */
export declare function hashRegularFileSync(filePath: string): string;
/** Synchronous startup gate used by the Cordis service constructor. */
export declare function verifyKernelIntegritySync(root: string, spec: KernelIntegritySpec): void;
/** Hash a file for tests and host manifest authoring. */
export declare function sha256File(filePath: string): Promise<string>;
/** Convenience for small fixture bytes in tests. */
export declare function sha256Utf8(text: string): string;
