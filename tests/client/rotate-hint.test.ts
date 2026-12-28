import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasKey, setLang, t } from '../../client/src/i18n.ts'
import { shouldLockLandscape } from '../../client/src/ui/rotate-hint.ts'

describe('shouldLockLandscape', () => {
  it('is true for a touch phone held upright with a narrow viewport', () => {
    expect(shouldLockLandscape({ touch: true, width: 390, height: 844 })).toBe(true)
    expect(shouldLockLandscape({ touch: true, width: 700, height: 900 })).toBe(true)
  })
  it('is false on desktop and on tablets', () => {
    expect(shouldLockLandscape({ touch: false, width: 1440, height: 900 })).toBe(false)
    expect(shouldLockLandscape({ touch: true, width: 1024, height: 1366 })).toBe(false)
  })
  it('is false when the phone is already in landscape', () => {
    expect(shouldLockLandscape({ touch: true, width: 844, height: 390 })).toBe(false)
    expect(shouldLockLandscape({ touch: true, width: 390, height: 390 })).toBe(false)
  })
})

describe('landscape tip copy and markup', () => {
  it('has short menu and in-game tips in all three languages and no dismiss key', () => {
    for (const l of ['zh', 'de', 'en'] as const) {
      setLang(l)
      expect(t('rotate.title').length).toBeGreaterThan(2)
      expect(t('rotate.text').length).toBeGreaterThan(2)
      expect(t('rotate.title')).not.toBe(t('rotate.text'))
    }
    setLang('zh')
    expect(t('rotate.title')).toBe('横屏体验更佳')
    expect(t('rotate.text')).toBe('请将手机横屏游玩')
    setLang('de')
    expect(hasKey('rotate.continue')).toBe(false)
  })
  it('index.html has a status tip, not a blocking dialog with a continue button', () => {
    const html = readFileSync(join(__dirname, '../../client/index.html'), 'utf8')
    expect(html).toContain('id="rotate-hint"')
    expect(html).toContain('id="rotate-text"')
    expect(html).not.toContain('rotate-continue')
    expect(html).not.toContain('aria-modal="true" aria-labelledby="rotate-title"')
  })
})
