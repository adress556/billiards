import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newGame, type Game } from '../../shared/game/index.ts'
import { breakNote, groupPl, hudModel, playerNames, traysOf, turnChange } from '../../client/src/ui/hud.ts'
import { GUIDE_LEN_KEY, camMenuItems } from '../../client/src/app/hud.ts'
import { GUIDE_LENS } from '../../client/src/ui/settings.ts'
import type { EightState, Verdict } from '../../shared/game/index.ts'
import { setLang, t, tf } from '../../client/src/i18n.ts'

const ball = (g: Game, id: number) => g.world.balls.find((b) => b.id === id)!
const names: [string, string] = ['Ada', 'Bo']

describe('hud model', () => {
  it('8-ball break: no groups, the breaker at the table, ball in hand behind the head string', () => {
    const g = newGame('8ball', 1, 0)
    const m = hudModel({ mode: 'match', game: g, names })
    expect(m.players.map((p) => [p.name, p.active])).toEqual([['Ada', true], ['Bo', false]])
    expect(m.eight).toEqual({ breakShot: true, open: true, rules: 'wpa' })
    expect(m.players[0].group).toBeNull()
    expect(m.players[0].tray).toEqual([])
    expect(m.ballInHand).toBe('kitchen')
    expect(m.over).toBeNull()
  })
  it('8-ball rules: the model names the variant (the scoreboard shows the pub rules)', () => {
    expect(hudModel({ mode: 'match', game: newGame('8ball', 1, 0, { eightRules: 'pub' }), names }).eight?.rules).toBe('pub')
    expect(hudModel({ mode: 'match', game: newGame('8ball', 1, 0), names }).eight?.rules).toBe('wpa')
  })
  it('8-ball groups: each player\'s tray is his group and the 8, potted ones filled', () => {
    const g = newGame('8ball', 1, 0)
    g.rules = { ...g.rules, phase: 'groups', groups: ['stripes', 'solids'], turn: 1, ballInHand: 'none' } as Game['rules']
    for (const id of [9, 10, 2]) ball(g, id).potted = true
    const m = hudModel({ mode: 'match', game: g, names })
    expect(m.players[0]).toMatchObject({ group: 'stripes', active: false })
    expect(m.players[0].tray!.filter((b) => b.on).map((b) => b.id)).toEqual([9, 10])
    expect(m.players[1]).toMatchObject({ group: 'solids', active: true })
    expect(m.players[1].tray!.map((b) => b.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(m.eight?.open).toBe(false)
  })
  it('8-ball open table: the trays come from the pot log (who potted what)', () => {
    const g = newGame('8ball', 1, 0)
    g.rules = { ...g.rules, phase: 'open', ballInHand: 'none' } as Game['rules']
    ball(g, 12).potted = true
    const m = hudModel({ mode: 'match', game: g, names, pots: [{ shooter: 0, ids: [12], foul: false }] })
    expect(m.players[0].tray).toEqual([{ id: 12, on: true }])
    expect(m.players[1].tray).toEqual([])
  })
  it('snooker: scores, break, points left, reds left, lead, over-… state, ball on and free ball', () => {
    const g = newGame('snooker', 2, 1)
    let m = hudModel({ mode: 'match', game: g, names })
    expect(m.snooker).toEqual({ breakPoints: 0, remaining: 147, redsLeft: 15, on: 'red', freeBall: false, diff: 0, leader: null, overcooked: false })
    expect(m.players.map((p) => p.score)).toEqual([0, 0])
    expect(m.players[1].active).toBe(true)
    expect(m.ballInHand).toBe('d')
    ball(g, 1).potted = true
    ball(g, 2).potted = true
    g.rules = { ...g.rules, scores: [12, 9], breakPoints: 5, on: 'colour', ballInHand: 'none' } as Game['rules']
    m = hudModel({ mode: 'match', game: g, names })
    // 13 reds × 8 + 27 + 7 for the colour now on; the reds left are read live from the world
    expect(m.snooker).toEqual({ breakPoints: 5, remaining: 13 * 8 + 27 + 7, redsLeft: 13, on: 'colour', freeBall: false, diff: 3, leader: 0, overcooked: false })
    expect(m.players.map((p) => p.score)).toEqual([12, 9])
    g.rules = { ...g.rules, on: 19, freeBall: true } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names }).snooker).toMatchObject({ on: 19, freeBall: true, redsLeft: 13 })
  })
  it('snooker: overcooked when the lead is larger than the points left, with the leader on the right side', () => {
    const g = newGame('snooker', 2, 1)
    g.rules = { ...g.rules, scores: [160, 0], ballInHand: 'none' } as Game['rules']
    let s = hudModel({ mode: 'match', game: g, names }).snooker!
    expect(s.remaining).toBe(147)
    expect(s).toMatchObject({ diff: 160, leader: 0, overcooked: true })
    g.rules = { ...g.rules, scores: [0, 150] } as Game['rules']
    s = hudModel({ mode: 'match', game: g, names }).snooker!
    expect(s).toMatchObject({ diff: 150, leader: 1, overcooked: true })
    g.rules = { ...g.rules, scores: [100, 0] } as Game['rules']
    s = hudModel({ mode: 'match', game: g, names }).snooker!
    expect(s).toMatchObject({ diff: 100, leader: 0, overcooked: false })
    g.rules = { ...g.rules, scores: [147, 0] } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names }).snooker).toMatchObject({ diff: 147, leader: 0, overcooked: false })
    g.rules = { ...g.rules, scores: [148, 0] } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names }).snooker).toMatchObject({ diff: 148, leader: 0, overcooked: true })
    g.rules = { ...g.rules, scores: [50, 50] } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names }).snooker).toMatchObject({ diff: 0, leader: null, overcooked: false })
  })
  it('game over: the winner with his name', () => {
    const g = newGame('8ball', 1, 0)
    g.rules = { ...g.rules, phase: 'over', winner: 1 } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names }).over).toEqual({ winner: 1, name: 'Bo' })
  })
  it('training: no players, no rules', () => {
    const m = hudModel({ mode: 'training', game: newGame('snooker', 1, 0), names })
    expect(m.mode).toBe('training')
    expect(m.snooker).toBeUndefined()
    expect(m.eight).toBeUndefined()
    expect(m.ballInHand).toBeNull()
  })
  it('turnChange says who comes to the table, only when it changes', () => {
    const a = hudModel({ mode: 'match', game: newGame('8ball', 1, 0), names })
    const g = newGame('8ball', 1, 0)
    g.rules = { ...g.rules, turn: 1 } as Game['rules']
    const b = hudModel({ mode: 'match', game: g, names })
    expect(turnChange(null, a)).toBe('Ada')
    expect(turnChange(a, a)).toBeNull()
    expect(turnChange(a, b)).toBe('Bo')
  })
  it('against the AI: its player shows "KI (<level>)" / "AI (<level>)" on the scoreboard and at the game end', () => {
    setLang('de')
    expect(playerNames(names, { player: 1, level: 3 })).toEqual(['Ada', 'KI (Profi)'])
    expect(playerNames(names, { player: 1, level: 0 })).toEqual(['Ada', 'KI (Leicht)'])
    expect(playerNames(names, null)).toEqual(names)
    setLang('en')
    expect(playerNames(names, { player: 1, level: 2 })).toEqual(['Ada', 'AI (Hard)'])
    const g = newGame('8ball', 1, 0)
    g.rules = { ...g.rules, phase: 'over', winner: 1 } as Game['rules']
    expect(hudModel({ mode: 'match', game: g, names: playerNames(names, { player: 1, level: 1 }) }).over).toEqual({ winner: 1, name: 'AI (Medium)' })
    setLang('de')
  })
})

describe('camera menu (P6)', () => {
  it('lists every camera mode in the cycling order, each with its i18n key, only the current one checked', () => {
    const items = camMenuItems('aim')
    expect(items.map((i) => i.mode)).toEqual(['aim', 'top', 'tv', 'side', 'far', 'corner', 'end'])
    expect(items.map((i) => i.key)).toEqual(['cam.aim', 'cam.top', 'cam.tv', 'cam.side', 'cam.far', 'cam.corner', 'cam.end'])
    expect(items.filter((i) => i.checked).map((i) => i.mode)).toEqual(['aim'])
    for (const m of ['aim', 'top', 'tv', 'side', 'far', 'corner', 'end'] as const) {
      const list = camMenuItems(m)
      expect(list).toHaveLength(7)
      expect(list.filter((i) => i.checked).map((i) => i.mode)).toEqual([m])
    }
    setLang('zh')
    for (const l of ['zh', 'de', 'en'] as const) {
      setLang(l)
      for (const i of items) expect(t(i.key).length).toBeGreaterThan(0)
    }
    setLang('de')
  })
})

describe('guide-length button (P6c: default / long / veryLong / max)', () => {
  it('every setting has its i18n label in all three languages', () => {
    expect(GUIDE_LENS.map((l) => GUIDE_LEN_KEY[l])).toEqual(['guideLen.default', 'guideLen.long', 'guideLen.veryLong', 'guideLen.max'])
    setLang('zh')
    expect(GUIDE_LENS.map((l) => t(GUIDE_LEN_KEY[l]))).toEqual(['默认', '长', '很长', '非常长'])
    expect(t('hud.guideLen').length).toBeGreaterThan(0)
    expect(t('hud.guideLenKey').length).toBeGreaterThan(0)
    for (const l of ['de', 'en'] as const) {
      setLang(l)
      for (const k of Object.values(GUIDE_LEN_KEY)) expect(t(k).length).toBeGreaterThan(0)
      expect(t('hud.guideLen').length).toBeGreaterThan(0)
      expect(t('hud.guideLenKey').length).toBeGreaterThan(0)
    }
    setLang('de')
  })
  it('the top-right HUD carries the button (icon + short label) and the label slot has a fixed width', () => {
    const html = readFileSync(new URL('../../client/index.html', import.meta.url), 'utf8')
    const btn = html.match(/<button id="gulen-btn"[^>]*>([\s\S]*?)<\/button>/)
    expect(btn).not.toBeNull()
    expect(btn![0]).toContain('class="hud-btn"')
    expect(btn![0]).toContain('data-glen="default"')
    expect(btn![1]).toContain('ico-glen')
    expect(btn![1]).toContain('class="label"')
    // in the top-right group, before the camera button
    const right = html.slice(html.indexOf('id="hud-right"'))
    expect(right.indexOf('id="gulen-btn"')).toBeGreaterThan(-1)
    expect(right.indexOf('id="gulen-btn"')).toBeLessThan(right.indexOf('id="cam-btn"'))
    const css = readFileSync(new URL('../../client/src/style.css', import.meta.url), 'utf8')
    expect(css).toContain('.ico-glen')
    expect(css).toMatch(/#gulen-btn \.label \{[^}]*min-width/)
    // touch target: the shared HUD button is at least 44 px tall and wide
    expect(css).toMatch(/\.hud-btn \{[^}]*min-height: 44px[^}]*min-width: 44px/)
  })
})

describe('break note', () => {
  const open = (turn: 0 | 1, groups: EightState['groups'] = [null, null]): Verdict<EightState> => ({
    state: { kind: '8ball', turn, phase: 'open', groups, ballInHand: 'none', winner: null, options: [] },
    foul: null, continues: true, placements: [], notes: ['legalBreak'],
  })
  it('names what went down in plain words, the table open, the breaker on (DE and EN)', () => {
    setLang('de')
    expect(breakNote(open(0), [11])).toBe('Halbe versenkt – Tisch bleibt offen, du bist weiter am Zug')
    expect(breakNote(open(0), [2, 4])).toBe('Volle versenkt – Tisch bleibt offen, du bist weiter am Zug')
    expect(breakNote(open(0), [3, 12])).toBe('Volle und Halbe versenkt – Tisch bleibt offen, du bist weiter am Zug')
    setLang('en')
    expect(breakNote(open(0), [11])).toBe('Stripe potted – table stays open, your turn again')
    expect(breakNote(open(0), [11, 13])).toBe('Stripes potted – table stays open, your turn again')
    expect(breakNote(open(0), [3, 12])).toBe('Solid and stripe potted – table stays open, your turn again')
    setLang('de')
  })
  it('names the computer or the opponent instead of „du“; a group given on the break (pub variant) is said', () => {
    setLang('de')
    expect(breakNote(open(1), [11], 'Computer (Profi)')).toBe('Halbe versenkt – Tisch bleibt offen, Computer (Profi) ist weiter am Zug')
    expect(breakNote(open(1, ['stripes', 'solids']), [2], 'Bo')).toBe('Volle versenkt – Bo spielt die Vollen, weiter am Zug')
    expect(tf('announce.groups', { name: 'Bo', group: groupPl('stripes') })).toBe('Bo spielt die Halben.')
    setLang('en')
    expect(breakNote(open(0, ['stripes', 'solids']), [11])).toBe('Stripe potted – you play Stripes, your turn again')
    expect(tf('announce.groups', { name: 'Bo', group: groupPl('solids') })).toBe('Bo plays Solids.')
    setLang('de')
    expect(breakNote(open(0, ['stripes', 'solids']), [11])).toBe('Halbe versenkt – du spielst die Halben, weiter am Zug')
  })
  it('nothing for a foul, an illegal break, a break without pots, a later stroke or snooker', () => {
    expect(breakNote({ ...open(0), foul: 'cueBallPotted', continues: false }, [11])).toBeNull()
    // a foul that (in some variant) still left the breaker on: no „well done“ note over it
    expect(breakNote({ ...open(0), foul: 'objectBallOffTable' }, [11])).toBeNull()
    expect(breakNote({ ...open(0), notes: ['illegalBreak'] }, [11])).toBeNull()
    expect(breakNote({ ...open(0), continues: false }, [])).toBeNull()
    expect(breakNote({ ...open(0), notes: [] }, [11])).toBeNull()
    expect(breakNote(open(0), [8])).toBeNull()
  })
  it('nothing when the 8 went down on a legal break: the rule notes say it, a decision follows', () => {
    setLang('de')
    // WPA: 8 + group balls, no foul → phase decision, notes legalBreak + eightOnBreak
    const eight: Verdict<EightState> = { ...open(0), state: { ...open(0).state, phase: 'decision', options: ['spotEightAndShoot', 'reRack'] }, notes: ['legalBreak', 'eightOnBreak'] }
    expect(breakNote(eight, [2, 8, 11])).toBeNull()
    expect(breakNote({ ...eight, state: { ...eight.state, phase: 'open' } }, [2, 8])).toBeNull()
    expect(breakNote({ ...eight, notes: ['legalBreak'] }, [2, 8])).toBeNull()
    const g = newGame('snooker', 1, 0)
    expect(breakNote({ state: g.rules as never, foul: null, continues: true, placements: [], notes: ['legalBreak'] }, [1])).toBeNull()
  })
})

describe('trays memo (the scoreboard is built every idle frame)', () => {
  it('the same trays while nothing changed; new ones after a stroke logged, new rules, a new world, a stroke number or completeness', () => {
    const g = newGame('snooker', 1, 0)
    const log: { shooter: 0 | 1; ids: number[]; foul: boolean }[] = [{ shooter: 0, ids: [1], foul: false }]
    const a = traysOf(g, log, true)
    expect(traysOf(g, log, true)).toBe(a)
    log.push({ shooter: 0, ids: [21], foul: false })
    const b = traysOf(g, log, true)
    expect(b).not.toBe(a)
    expect(b[0]).toEqual([{ id: 1, on: true, n: 1 }, { id: 21, on: true, n: 1 }])
    expect(traysOf(g, log, false)).toEqual([[], []])
    expect(traysOf(g, log, true)).toEqual(b)
    let prev = traysOf(g, log, true)
    g.rules = { ...g.rules } as Game['rules']
    expect(traysOf(g, log, true)).not.toBe(prev)
    prev = traysOf(g, log, true)
    g.world = { ...g.world }
    expect(traysOf(g, log, true)).not.toBe(prev)
    prev = traysOf(g, log, true)
    g.shotNo++
    expect(traysOf(g, log, true)).not.toBe(prev)
    prev = traysOf(g, log, true)
    expect(traysOf(g, [...log], true)).not.toBe(prev)
  })
})
