export const name: 'alaira-profile-skills'
export const inject: readonly ['skills']
export function apply(ctx: { readonly skills: { register(skill: unknown): () => void } }, config: unknown): void
