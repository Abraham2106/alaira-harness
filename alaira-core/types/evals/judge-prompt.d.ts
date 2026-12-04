import type { JudgeRequest } from './ports.ts';
import type { JudgeVerdict } from './types.ts';
export declare const JUDGE_PROMPT_VERSION = "judge-prompt-v2";
/** JSON Schema advertised to judge providers; local parsing remains authoritative. */
export declare const JUDGE_SCHEMA: {
    type: string;
    properties: {
        explanation: {
            type: string;
        };
        verdict: {
            type: string;
            enum: string[];
        };
    };
    required: string[];
    additionalProperties: boolean;
};
export interface JudgeMessage {
    readonly role: 'system' | 'user';
    readonly content: string;
}
/** Build the stable system/user messages; untrusted text is escaped before it enters XML-like tags. */
export declare function buildJudgeMessages(request: JudgeRequest): readonly JudgeMessage[];
/** Parse exactly one strict judge JSON object into its normalized verdict. */
export declare function parseVerdict(text: string): JudgeVerdict;
