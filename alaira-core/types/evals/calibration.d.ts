export type HumanLabel = 'correct' | 'incorrect';
export type CalibrationVerdict = HumanLabel | 'unknown';
export interface JudgeLabelEntry {
    readonly artifactHash: string;
    readonly taskId: string;
    readonly label: HumanLabel;
}
export interface JudgeLabelSet {
    readonly format: 'alaira-judge-labels';
    readonly formatVersion: 1;
    readonly labeler: string;
    readonly labels: readonly JudgeLabelEntry[];
}
export interface JudgeCalibrationObservation {
    readonly artifactHash: string;
    readonly taskId: string;
    readonly verdict: CalibrationVerdict;
}
export interface CalibrationMetadata {
    readonly judgeFingerprint: string;
    /** Identity used for the simple self-labeler guard; it is not persisted. */
    readonly judgeIdentity: string;
    readonly rubricHashes: readonly string[];
    readonly date: string;
    /** Human-doubtful items are excluded before labelling and reported separately. */
    readonly excludedDoubtful?: number;
}
export interface ConfusionMatrix {
    readonly humanCorrect: Readonly<{
        readonly judgeCorrect: number;
        readonly judgeIncorrect: number;
        readonly judgeUnknown: number;
    }>;
    readonly humanIncorrect: Readonly<{
        readonly judgeCorrect: number;
        readonly judgeIncorrect: number;
        readonly judgeUnknown: number;
    }>;
}
export interface WilsonMetric {
    readonly numerator: number;
    readonly denominator: number;
    readonly rate: number;
    readonly interval: Readonly<{
        readonly lower: number;
        readonly upper: number;
    }>;
}
export interface CalibrationMetrics {
    /** Non-unknown judge responses / all labelled responses. */
    readonly coverage: WilsonMetric;
    /** Exact human/judge matches / all labelled responses; unknown is a mismatch. */
    readonly agreement: WilsonMetric;
    /** Judge-correct / human-incorrect; unknown remains in the denominator. */
    readonly falseCorrectRate: WilsonMetric;
    /** Cohen's kappa over only examples where the judge did not answer unknown. */
    readonly kappa: number;
    readonly kappaPairs: number;
}
export interface CalibrationRecord {
    readonly format: 'alaira-judge-calibration';
    readonly formatVersion: 1;
    readonly judgeFingerprint: string;
    readonly rubricHashes: readonly string[];
    readonly labeler: string;
    readonly date: string;
    readonly excludedDoubtful: number;
    readonly sampleSize: number;
    readonly humanIncorrect: number;
    readonly matrix: ConfusionMatrix;
    readonly metrics: CalibrationMetrics;
    readonly minimumsMet: boolean;
    readonly calibrated: boolean;
}
/** Parse the documented human-label JSON and reject duplicate artifact/task identities. */
export declare function parseJudgeLabels(raw: unknown): JudgeLabelSet;
/** Calculate calibration measures and create the context-bound record described in 05 §6. */
export declare function calibrateJudge(rawLabels: unknown, rawObservations: readonly JudgeCalibrationObservation[], metadata: CalibrationMetadata): CalibrationRecord;
/** Return true only for a passing calibration bound to the current judge and exact rubric-hash set. */
export declare function isCalibrationValid(rawRecord: unknown, judgeFingerprint: string, rubricHashes: readonly string[]): boolean;
export declare function parseCalibrationRecord(raw: unknown): CalibrationRecord;
