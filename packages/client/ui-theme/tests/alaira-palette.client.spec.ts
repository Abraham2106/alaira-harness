/** ALAIRA overrides the tokens consumed by the shell, not only floating layers. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseRules } from './stylesheet-scan.ts'

const rules = parseRules(readFileSync(new URL('../src/styles/alaira.css', import.meta.url), 'utf8'))

describe('ALAIRA palette', () => {
  it.each([
    ['body', '#fafaf7', '#f0f0eb', '#b15f46'],
    ['body[data-ds-dark-theme]', '#191919', '#222220', '#d4a27f'],
  ])('colors the %s canvas, sidebar and primary action', (selector, canvas, sidebar, action) => {
    const tokens = new Map(rules.find(rule => rule.selectors.includes(selector))?.declarations)
    expect(tokens.get('--dsw-alias-bg-base')).toBe(canvas)
    expect(tokens.get('--dsw-specific-sidebar-fill')).toBe(sidebar)
    expect(tokens.get('--dsw-alias-button-primary-fill')).toBe(action)
    expect(tokens.get('--dsw-alias-onboarding-accent')).toBe(selector === 'body' ? '#b15f46' : '#d4a27f')
    expect(tokens.get('--dsw-specific-menu')).toBe('var(--dsw-menu-surface-fill)')
    expect(tokens.get('--dsw-specific-input-major')).toBeDefined()
    expect(tokens.get('--dsw-specific-sidebar-nav-item-active-accent')).toBeDefined()
    if (selector === 'body') {
      expect(tokens.get('--dsw-gradient-onboarding-blue-stops')).toContain('#cc785c')
      expect(tokens.get('--dsw-gradient-onboarding-blue-stops')).not.toContain('#3964fe')
      expect(tokens.get('--dsw-alias-onboarding-secondary-fill')).toBe('#f0f0eb')
    } else {
      expect(tokens.get('--dsw-alias-onboarding-secondary-fill')).toBe('#262625')
    }
  })

  it('keeps the focus ring on the ALAIRA focus blue', () => {
    const tokens = new Map(rules.find(rule => rule.selectors.includes(':root'))?.declarations)
    expect(tokens.get('--dsw-focus-ring-color')).toBe('#618af2')
  })
})
