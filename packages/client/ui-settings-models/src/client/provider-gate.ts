/** Host catalogue refusals that belong to the model host, not an Alaira account. */
const PROVIDER_GATE = /Catalogue HTTP (?:401|403)\b[\s\S]*(?:gated|private)/i

/**
 * Replace a gated or private host refusal with the local explanation.
 * Other catalogue failures stay verbatim.
 * @param message - error text from the local catalogue service.
 * @param gatedCopy - explanation that names the provider and declines a global account.
 * @returns the explanation for a host gate, otherwise the original message.
 */
export function explainProviderGate(message: string, gatedCopy: string): string {
  return PROVIDER_GATE.test(message) ? gatedCopy : message
}
