import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../client/src/style.css', import.meta.url), 'utf8')
const spinSrc = readFileSync(new URL('../../client/src/ui/spin.ts', import.meta.url), 'utf8')

describe('spin disc style (P6d): clean ivory disc, dashed 80 % safe circle, deep red warning only while adjusting', () => {
  it('has no permanent risk ring or green safe fill any more', () => {
    expect(css).not.toContain('.spin-risk')
    expect(css).not.toContain('#spin-disc.risk {') // no class-triggered permanent ring
    expect(spinSrc).not.toContain("'spin-risk'")
    // the safe circle is a hollow dashed grey ring at 80 % of the disc (SPIN_SAFE_MAX 0.48 / 0.60), not a fill
    const safe = css.match(/#spin-disc \.spin-safe \{([^}]*)\}/)
    expect(safe).not.toBeNull()
    expect(safe![1]).toContain('width: var(--safe, 80%)')
    expect(safe![1]).toContain('height: var(--safe, 80%)')
    expect(safe![1]).toContain('background: none')
    expect(safe![1]).toMatch(/border: 1\.\d+px dashed rgba\(/)
  })
  it('the disc is an ivory radial gradient with a thin border and inset shadow; the dot is 12 px with a white rim', () => {
    const disc = css.match(/#spin-disc \{([^}]*)\}/)
    expect(disc).not.toBeNull()
    expect(disc![1]).toContain('--risk: 0')
    expect(disc![1]).toMatch(/radial-gradient\(circle at 36% 30%, #fbf8f2[^;]*#f7f4ee[^;]*#d8d2c6/)
    expect(disc![1]).toContain('inset 0 -6px 12px')
    expect(disc![1]).toMatch(/border: 1px solid/)
    const dot = css.match(/#spin-disc \.spin-dot \{([^}]*)\}/)
    expect(dot).not.toBeNull()
    expect(dot![1]).toContain('width: 12px')
    expect(dot![1]).toContain('height: 12px')
    expect(dot![1]).toContain('0 0 0 2px #fff')
    // the crosshair is a plain grey cross (two 1px lines), no outer dashed ring on .spin-ring any more
    const ring = css.match(/#spin-disc \.spin-ring \{([^}]*)\}/)
    expect(ring).not.toBeNull()
    expect(ring![1]).not.toContain('border:')
    expect(css).toMatch(/#spin-disc \.spin-ring::before \{[^}]*width: 1px/)
    expect(css).toMatch(/#spin-disc \.spin-ring::after \{[^}]*height: 1px/)
  })
  it('the warning is a deep red rim + inner glow whose opacity is --risk; it is only written while adjusting', () => {
    const glow = css.match(/#spin-disc::before \{([^}]*)\}/)
    expect(glow).not.toBeNull()
    expect(glow![1]).toContain('opacity: var(--risk, 0)')
    // P6d: deeper red edge (3 px ring, alpha 0.78), inner glow and outer glow — clearly stronger than P6c's 0.35
    expect(glow![1]).toContain('inset 0 0 0 3px rgba(176, 18, 16, .78)')
    expect(glow![1]).toContain('inset 0 0 14px 2px rgba(196, 44, 30, .62)')
    expect(glow![1]).toContain('0 0 14px rgba(206, 52, 32, .55)')
    const alphas = [...glow![1]!.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map((m) => Number(m[1] ?? 'NaN'))
    expect(alphas.length).toBeGreaterThanOrEqual(3)
    for (const a of alphas) {
      expect(a).toBeGreaterThan(0.5) // clearly deeper than P6c (≤ 0.35)
      expect(a).toBeLessThanOrEqual(0.8)
    }
    // fade out after release in 250 ms; while dragging / holding an arrow key it shows at once
    expect(glow![1]).toContain('transition: opacity .25s ease-out')
    expect(css).toMatch(/#spin-disc\.adjusting::before \{ transition-duration: \.08s; \}/)
    // spin.ts drops --risk to 0 unless the disc is being adjusted (drag or arrow keys)
    expect(spinSrc).toContain('adjusting ? riskVal : 0')
    expect(spinSrc).toContain("setProperty('--risk'")
    expect(spinSrc).toContain('spinRisk(Math.hypot(')
    expect(spinSrc).toContain("classList.toggle('adjusting'")
    // the dot only deepens a little with the risk, no orange glow / colour swap
    expect(css).not.toContain('#ff5a1f')
    expect(css).toMatch(/#spin-disc \.spin-dot::after \{[^}]*opacity: calc\(var\(--risk, 0\) \* \.\d+\)/)
  })
})
