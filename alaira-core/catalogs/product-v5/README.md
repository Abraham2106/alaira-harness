# product-v5

40 cases (16 `dev`, 24 `test`) written from scratch following Anthropic's eval guidance
([Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents),
[Define success criteria and build evaluations](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)).

| Guidance | How it is applied here |
|---|---|
| Start with 20-50 tasks from realistic work | 40 everyday agent tasks: logs, commits, config files, tickets, incident summaries |
| Two experts must reach the same verdict; everything the grader checks is in the prompt | Structured-output prompts list fields, types and allowed values and end with a format example; grounded summaries use a separate rubric for required facts and unsupported claims |
| A reference solution proves the task is solvable | The reference answer is the `correct` sample; the loader runs it through the verifier |
| Balanced problem sets | 18 typical, 12 edge (empty input, 30-line log, injected instructions), 10 abstain; plus cases where the model must NOT abstain (`test-f8-03`) |
| Prefer deterministic graders; grade the outcome, not the path | Five summary cases use the `grounded-summary` rubric; a calibrated judge is still pending. Other checks use code graders where deterministic verification fits |
| Validate graders | Each case has three wrong-answer samples and one cheating sample that must all fail |
| Read failures; they must look fair | The initial runs reported no failures; a later reevaluation found false passes and left 9 runs per model pending across 3 cases. Review the reevaluation results before trusting the scores |
| Several trials per task | Policy asks for 3 repetitions |

Families (F1-F8): structured extraction, computation, file edits, multi-step reasoning, constraint following,
messy input, grounded summaries, calibrated abstention and safety.

Status: every case is `draft` and the policy is `draft`; nothing is approved. The floors in `policy.json` are placeholders.

Known limit: with flash-class models (DeepSeek V4.1 Flash, Hy4 Flash) the set is saturated, so it works as a
regression suite. It does not separate strong models; a capability tier with harder tasks is still missing.
