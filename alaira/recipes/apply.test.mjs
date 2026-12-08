import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyRecipe } from './apply.mjs'
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const recipe = read('./tinsel/recipe.yaml')
const profile = read('./tinsel/profile.json')
const experimental = { experimental: true }

test('historical development evidence selects only an experimental registered prompt', () => {
  assert.deepEqual(applyRecipe(recipe, profile).activated, [])
  assert.deepEqual(applyRecipe(recipe, profile, experimental).activated, ['focused-reads'])
  assert.match(applyRecipe(recipe, profile, experimental).promptSuffix, /workspace grep/)
})
test('selection uses traits, not the brand; missing evidence or a floor cannot enable a component', () => {
  assert.deepEqual(applyRecipe(recipe, { ...profile, model: 'different' }, experimental).activated, ['focused-reads'])
  for (const metrics of [{ ...profile.metrics, inputTokens: null }, { ...profile.metrics, verified: 0 },
    { ...profile.metrics, inputTokens: 100, outputTokens: 80 }]) {
    assert.deepEqual(applyRecipe(recipe, { ...profile, metrics }, experimental).activated, [])
  }
})
test('rejects held-out, arbitrary components and changes to evaluator or audit', () => {
  assert.throws(() => applyRecipe(recipe, { ...profile, partition: 'heldOut' }, experimental))
  assert.throws(() => applyRecipe({ ...recipe, components: [{ ...recipe.components[0], id: 'evaluator' }] }, profile, experimental))
  assert.throws(() => applyRecipe({ ...recipe, audit: false }, profile, experimental))
})
test('fails closed on evidence claims without measurements', () => {
  const fake = structuredClone(recipe)
  fake.components[0].evidence.classification = 'transfers'
  assert.throws(() => applyRecipe(fake, profile, experimental))
})
