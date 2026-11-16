/** Compact details for the model selector; the GGUF filename remains the identity source. */
export function localModelDescription(model: { name: string; size?: number }): string {
  const quant = model.name.match(/(?:^|[-.])(IQ\d_[A-Z0-9_]+|Q\d_[A-Z0-9_]+|Q\d|BF16|F16|F32)(?=[-.]|$)/i)?.[1]
  const size = model.size === undefined ? undefined : model.size >= 1073741824 ? `${(model.size / 1073741824).toFixed(1)} GiB` : `${(model.size / 1048576).toFixed(0)} MiB`
  return [quant, size].filter(Boolean).join(' · ')
}
