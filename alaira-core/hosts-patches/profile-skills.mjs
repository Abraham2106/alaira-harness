// Profile skills surface (see profile-patch.ts): registers each profile SKILL.md as a DSH runtime skill.
// A runtime skill is instruction text the model loads with the `skill` tool. It cannot add a tool or an authority;
// the evaluated agent's fixed tool policy and audit still decide every call.
export const name = 'alaira-profile-skills'
export const inject = ['skills']
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function apply(ctx, config) {
  const skills = config?.skills
  if (!Array.isArray(skills) || skills.length === 0 || skills.length > 8) {
    throw new Error('alaira-profile-skills: skills must be a list of 1..8 entries')
  }
  for (const skill of skills) {
    const keys = skill === null || typeof skill !== 'object' ? [] : Object.keys(skill).sort().join(',')
    if (keys !== 'content,description,name' || typeof skill.name !== 'string' || !NAME.test(skill.name)
      || typeof skill.description !== 'string' || skill.description.length === 0 || typeof skill.content !== 'string') {
      throw new Error('alaira-profile-skills: each skill needs exactly a kebab-case name, a description and content')
    }
  }
  for (const { name, description, content } of skills) {
    ctx.skills.register({ name, description, content, source: 'runtime', invocation: { modelInvocable: true, userInvocable: false } })
  }
}
