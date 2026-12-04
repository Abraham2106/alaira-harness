export declare const SUBJECT_PATHS: readonly string[];
export declare function subjectPaths(repo: string, profile?: string): readonly string[];
export declare function computeSubject(repo: string, profile?: string): {
    readonly digest: string;
    readonly commit: string;
};
