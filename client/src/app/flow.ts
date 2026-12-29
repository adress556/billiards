import type { PerspectiveCamera } from 'three'
import { eightRulesOf, type EightOption, type EightRules, type Game, type GameKind, type PlayResult, type SnookerOption } from '../../../shared/game/index.ts'
import type { Table } from '../../../shared/sim/index.ts'
import { ShotController } from '../game/controller.ts'
import { potsOf } from '../game/tray.ts'
import { foulText, noteText, onLang, t, tf } from '../i18n.ts'
import { toThree } from '../render/coords.ts'
import { toScreen } from '../render/picking.ts'
import { createAnnouncer, createBanner } from '../ui/announce.ts'
import { closeAll, decisionDialog, gameOverDialog, modalOpen, openModal, type Modal } from '../ui/dialogs.ts'
import { ballIcon, breakNote, createScoreboard, groupPl, hudModel, playerNames, turnChange, type HudModel } from '../ui/hud.ts'
import type { PadVendor } from '../input/pad-nav.ts'
import { controlsHelp, displayName, pauseMenu, startMenu, type MenuChoice, type Mode } from '../ui/menu.ts'
import { cleanName, saveSettings, settingsPanel, type Settings } from '../ui/settings.ts'
import { createTableUi, promptFor } from '../ui/table-ui.ts'
import { boardMode, boardToggleLabelKey, initialBoardOpen, toggleBoard } from '../ui/scoreboard-state.ts'
import type { Session } from './session.ts'
import type { AiLevel } from '../../../shared/ai/index.ts'
import { guideDialog } from '../ui/guide.ts'
import { aboutDialog } from '../ui/about.ts'
import { staleDecision } from './decision-dialog.ts'
import { Achiever, type Seats } from '../achievements/index.ts'
import { ProfileStore } from '../achievements/profiles.ts'
import type { StrokeDone } from './session.ts'
import type { CamMode } from '../render/camera.ts'

const profileStorage = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export interface FlowDeps {
  session: () => Session
  table: () => Table
  camera: PerspectiveCamera
  canvas: HTMLCanvasElement
  /** No menus, no scoreboard (fixed screenshot views, `&hud=0`). */
  hidden: boolean
  settings: Settings
  /** "Play" in the start menu: set up the chosen game. */
  start(c: MenuChoice): void
  /** The game picked in the start menu: the table behind it switches at once. */
  preview(kind: GameKind): void
  /** "Again" / "new game": the same game afresh. */
  restart(): void
  /** Back to the start menu. */
  mainMenu(): void
  /** Settings changed (they apply live); `prev` the old ones. */
  apply(s: Settings, prev: Settings): void
  menuOpen(): boolean
  /** The glyph vendor of the pad pressed last (the controls help's controller section; Xbox before any). */
  padVendor?: () => PadVendor
  /** Debug (`&noguide=1`, the e2e counter): the start menu without „Anleitung“ and „Über die App“. */
  noGuide?: boolean
  /** The animated controls help („So spielst du“): the pause menu's „Bedienung“ and the guide open it. */
  tour?: () => void
}

/**
 * The game around the table: the start and pause menus (Escape), the settings, the rule dialogs (decision, game
 * over), the scoreboard, the prompt line with the call hotspots and the nomination bar, the foul banner and the
 * screen reader's announcements. `frame` runs once per frame and opens what the game's phase asks for.
 */
export function createFlow(d: FlowDeps) {
  const coarse = matchMedia('(pointer: coarse)').matches
  let settings = d.settings
  /**
   * The names shown (typed names from the settings, else the default in the current language); the computer's player
   * as „Computer (<Stufe>)“.
   */
  const shownNames = (): [string, string] => {
    const ai = d.session().aiState()
    return playerNames([displayName(settings.names[0], 0), displayName(settings.names[1], 1)], ai && { player: ai.player, level: ai.level })
  }
  // the offline build has no online mode anymore: normalise a previously saved "online" mode to a local one
  const localMode = (m: Mode): Mode => (m === 'online' ? 'match' : m)
  let choice: MenuChoice = { kind: '8ball', mode: localMode(settings.mode), names: [...settings.names], level: settings.aiLevel, eightRules: settings.eightRules }
  const announcer = createAnnouncer(document.getElementById('live')!)
  // the achievements: profiles by the names on this device, fed by every finished stroke (achievements/; display hidden in P1)
  const profiles = new ProfileStore(profileStorage())
  const achiever = new Achiever(profiles)
  /** Who plays on each seat at this page: a profile name, null for the computer or nobody. */
  const seats = (): Seats => {
    const s = d.session()
    const me = displayName(settings.names[0], 0)
    if (s.mode === 'training') return [me, null]
    const out: Seats = [me, displayName(settings.names[1], 1)]
    const ai = s.aiState()
    if (ai) out[ai.player] = null
    return out
  }
  const banner = createBanner(document.getElementById('banner')!, announcer.say)
  const scoreEl = document.getElementById('scoreboard')!
  const board = createScoreboard(scoreEl)
  const scoreToggle = document.getElementById('score-toggle') as HTMLButtonElement | null
  const boardKind = boardMode()
  let boardOpen = initialBoardOpen(boardKind)
  let boardShown = false
  /** Writes the collapse class, the toggle's visibility/text and its aria state; nothing changes unless needed. */
  function applyBoard(): void {
    scoreEl.classList.toggle('collapsed', !boardOpen)
    if (!scoreToggle) return
    // the toggle only exists while the board is collapsed; an open board shows no overlapping button
    const show = !boardOpen && boardShown && !d.hidden
    if (scoreToggle.hidden === show) scoreToggle.hidden = !show
    const expanded = String(boardOpen)
    if (scoreToggle.getAttribute('aria-expanded') !== expanded) scoreToggle.setAttribute('aria-expanded', expanded)
    if (!show) return
    const label = `${t('score.label')} ▾`
    if (scoreToggle.textContent !== label) scoreToggle.textContent = label
    const tip = t(boardToggleLabelKey(boardOpen))
    if (scoreToggle.getAttribute('aria-label') !== tip) scoreToggle.setAttribute('aria-label', tip)
    if (scoreToggle.title !== tip) scoreToggle.title = tip
  }
  function setBoardOpen(open: boolean): void {
    if (boardOpen === open) return
    boardOpen = open
    applyBoard()
  }
  scoreToggle?.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    setBoardOpen(toggleBoard(boardOpen))
  })
  // clicking an open scoreboard collapses it; the tap never falls through to the table
  scoreEl.addEventListener('pointerdown', (e) => {
    if (boardOpen) e.stopPropagation()
  })
  scoreEl.addEventListener('click', (e) => {
    if (!boardOpen) return
    e.preventDefault()
    e.stopPropagation()
    setBoardOpen(false)
  })
  applyBoard()
  // ball in hand on a touch screen: the second step (place the previewed cue ball), bottom centre
  const placeBox = document.getElementById('place-confirm') as HTMLElement | null
  const placeHint = document.getElementById('place-hint') as HTMLElement | null
  const placeBtn = document.getElementById('place-confirm-btn') as HTMLButtonElement | null
  let placeShown = false
  function applyPlace(show: boolean, enabled: boolean): void {
    if (!placeBox || !placeBtn) return
    if (placeShown !== show) {
      placeShown = show
      placeBox.hidden = !show
    }
    if (placeBtn.disabled === enabled) placeBtn.disabled = !enabled
    if (!show) return
    const label = t('place.confirm')
    if (placeBtn.textContent !== label) placeBtn.textContent = label
    if (placeHint) {
      const hint = t('place.hint')
      if (placeHint.textContent !== hint) placeHint.textContent = hint
    }
  }
  // the button never lets a press or a click fall through to the table
  placeBox?.addEventListener('pointerdown', (e) => e.stopPropagation())
  placeBtn?.addEventListener('pointerdown', (e) => e.stopPropagation())
  placeBtn?.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!placeBtn.disabled) d.session().confirmPlace()
  })
  const tableUi = createTableUi(
    { prompt: document.getElementById('prompt')!, spots: document.getElementById('pocket-spots')! },
    { call: (p) => d.session().call(p), nominate: (id) => d.session().nominate(id) },
  )
  let lastModel: HudModel | null = null
  let lastSession: Session | null = null
  let dialog: Modal | null = null
  let dialogFor: 'decide' | 'over' | null = null
  /** The stroke number the decision dialog was opened at. */
  let decideAt = 0
  let lastBanner = ''
  let promptShown = false

  /** Applies new settings (live), saving them unless `persist` is false (the volume while it is dragged). */
  function setSettings(s: Settings, persist = true): void {
    const prev = settings
    settings = s
    if (persist) saveSettings(s)
    d.apply(s, prev)
    panel?.sync()
  }
  let panel: ReturnType<typeof settingsPanel> | null = null
  function openSettings(): void {
    const p = settingsPanel(() => settings, setSettings)
    panel = p
    let m: Modal | null = null
    m = openModal({
      title: () => t('settings.title'),
      className: 'settings-dialog',
      body: p.el,
      dismissible: true,
      onDismiss: () => (panel = null),
      buttons: [{ label: () => t('settings.done'), primary: true, id: 'settings-done', onClick: () => (m?.close(), (panel = null)) }],
    })
  }
  // a language change re-texts the open dialogs in place (retext.ts); the scoreboard and the prompt are rebuilt
  onLang(() => {
    board.refresh()
    tableUi.refresh()
    applyBoard()
  })

  /** „Regeln: chinesisch (CBSA)“ / "Rules: Chinese (CBSA)". */
  const rulesLine = (r: EightRules): string =>
    tf('online.lobbyRules', { rules: t(r === 'pub' ? 'rules.pub' : r === 'chinese' ? 'rules.chinese' : 'rules.wpa') })

  /** The start menu. */
  function openStart(kind: GameKind): void {
    choice = { ...choice, kind, names: [...settings.names], mode: localMode(settings.mode), level: settings.aiLevel, eightRules: settings.eightRules }
    startMenu({
      choice,
      location: settings.location,
      onLocation: (location) => setSettings({ ...settings, location }),
      kind: (k) => {
        choice = { ...choice, kind: k }
        d.preview(k)
      },
      play: (c) => {
        choice = c
        setSettings({ ...settings, names: c.names, mode: c.mode, aiLevel: c.level, eightRules: c.eightRules ?? settings.eightRules })
        lastModel = null
        d.start(c)
      },
      settings: openSettings,
      ...(d.noGuide ? {} : { guide: () => void guideDialog(d.padVendor, undefined, d.tour), about: () => void aboutDialog() }),
      profiles,
    })
  }

  function pause(): void {
    if (d.hidden || d.menuOpen() || modalOpen()) return
    const s = d.session()
    const r = s.mode !== 'training' && s.shots.game.rules.kind === '8ball' ? eightRulesOf(s.shots.game.rules) : null
    pauseMenu({
      ...(r ? { rules: () => rulesLine(r) } : {}),
      resume: () => {},
      settings: openSettings,
      controls: d.tour ?? (() => void controlsHelp(d.padVendor)),
      newGame: () => {
        lastModel = null
        d.restart()
      },
      main: () => {
        lastModel = null
        d.mainMenu()
        openStart(choice.kind)
      },
    })
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.repeat && !modalOpen()) pause()
  })

  /** A stroke's result after its playback: the foul (or the rule notes) as a banner, said aloud. */
  function result(r: PlayResult & { ok: true }): void {
    const s = d.session()
    if (s.mode === 'training') return
    const v = r.verdict
    const parts: string[] = []
    // a legal 8-ball break with pots: one note in plain words (what went down, the table open, the breaker on) instead
    // of „Gültiger Anstoß“
    const st = v.state
    const ai = s.aiState()
    const remote = !!(ai && ai.player === st.turn)
    const plain = breakNote(v, potsOf(r.events), remote ? shownNames()[st.turn] : null)
    if (plain) parts.push(plain)
    else {
      if (v.foul) parts.push(foulText(v.foul))
      for (const n of v.notes) if (!(v.foul && (n === 'won' || n === 'lost'))) parts.push(noteText(n))
    }
    if (parts.length) {
      lastBanner = parts.join(' · ')
      banner.show(lastBanner, v.foul ? 'foul' : 'note')
    }
  }

  function overResult(g: Game, m: HudModel): HTMLElement {
    const el = document.createElement('div')
    el.className = 'over-result'
    m.players.forEach((p, i) => {
      const row = document.createElement('div')
      row.className = `over-row${m.over?.winner === i ? ' win' : ''}`
      const n = document.createElement('span')
      n.textContent = p.name
      const v = document.createElement('b')
      if (g.kind === 'snooker') v.textContent = String(p.score ?? 0)
      else if (p.group) {
        v.textContent = t(p.group === 'solids' ? 'hud.solids' : 'hud.stripes')
        v.prepend(ballIcon('8ball', p.group === 'solids' ? 1 : 9))
      } else v.textContent = '–'
      row.append(n, v)
      el.append(row)
    })
    return el
  }

  return {
    openStart,
    pause,
    result,
    /** A finished stroke (session `stroke`): the achievements count it for the profiles playing. */
    strokeDone(x: StrokeDone): void {
      const s = d.session()
      const ai = s.aiState()
      achiever.stroke(x, s.mode === 'training' ? 'training' : ai ? 'ai' : 'match', seats(), ai ? { player: ai.player, level: ai.level } : null)
    },
    cameraUsed(m: CamMode): void {
      achiever.camera(seats(), m)
    },
    replayed(): void {
      achiever.replay(seats())
    },
    frameStart(): void {
      achiever.frameStart()
    },
    names: shownNames,
    /** Whether a prompt line or the nomination bar is shown (the aiming hint gives way to it). */
    promptShown: () => promptShown,
    /** Key G: the guide level, saved with the settings. */
    setGuides(g: Settings['guides']): void {
      setSettings({ ...settings, guides: g })
    },
    /** Sound button: toggles the sound on or off (all effects and ambience), saved with the settings. */
    toggleSound(): void {
      setSettings({ ...settings, sound: !settings.sound })
    },
    /** Orientation button: remembers the chosen orientation (landscape or portrait) in the settings. */
    setOrient(orient: Settings['orient']): void {
      setSettings({ ...settings, orient })
    },
    /** Guide-length button: remembers short / mid / long / auto in the settings. */
    setGuideLen(guideLen: Settings['guideLen']): void {
      setSettings({ ...settings, guideLen })
    },
    /**
     * Once per frame. While a stroke starts and runs (`busy`) nothing on the page changes: the controller already
     * holds the game after the stroke (the scoreboard would give the result away), and any layout change in those
     * frames cost a 70–110 ms frame (see the task-5 fix report).
     */
    frame(busy: boolean): void {
      const s = d.session()
      if (s !== lastSession) {
        lastSession = s
        lastModel = null
        boardOpen = initialBoardOpen(boardKind)
        applyBoard()
        banner.hide()
        if (dialog) dialog.close()
        dialog = null
        dialogFor = null
      }
      if (d.hidden || !s.interactive) {
        promptShown = false
        boardShown = false
        board.render(null)
        applyBoard()
        applyPlace(false, false)
        tableUi.render(null)
        return
      }
      const names = shownNames()
      if (busy) return
      const g = s.shots.game
      const menu = d.menuOpen()
      const model = menu ? null : hudModel({ mode: s.mode === 'training' ? 'training' : 'match', game: g, names, pots: s.shots instanceof ShotController ? s.shots.pots.strokes : undefined, potsComplete: s.shots instanceof ShotController ? s.shots.pots.complete : true })
      board.render(model)
      boardShown = model !== null
      applyBoard()
      // announcements: who comes to the table, the game's end
      if (model) {
        const who = turnChange(lastModel, model)
        if (who) {
          // a new shooter / new shot is announced; the board stays as the person left it (collapsed stays collapsed)
          // and the turn flash only shows while the board is open
          if (boardOpen && lastModel) board.flashActive()
          announcer.say(tf('announce.turn', { name: who }))
        }
        const groups = model.players.findIndex((p, i) => p.group && !lastModel?.players[i]?.group)
        if (lastModel && groups >= 0) announcer.say(tf('announce.groups', { name: model.players[groups]!.name, group: groupPl(model.players[groups]!.group!) }))
        if (model.over && !lastModel?.over) announcer.say(tf('announce.over', { name: model.over.name }))
        lastModel = model
      }
      // the rule dialogs, when nothing else is open
      const phase = s.phase()
      if (dialog && !dialog.open) {
        dialog = null
        dialogFor = null
      }
      const ended = model?.over ?? null
      if (!menu && s.mode !== 'training' && s.shots instanceof ShotController) {
        // an open decision dialog whose frame ended: it would offer a choice that no longer exists and hold back the end dialog
        if (dialogFor === 'decide' && dialog && staleDecision(decideAt, { decide: phase === 'decide', shotNo: g.shotNo, over: !!ended })) {
          dialog.close()
          dialog = null
          dialogFor = null
        }
        if (phase === 'decide' && dialogFor !== 'decide' && !modalOpen() && !s.aiOwns()) {
          const r = g.rules
          const who = names[r.turn]
          announcer.say(tf('announce.decide', { name: who }))
          dialogFor = 'decide'
          decideAt = g.shotNo
          dialog = decisionDialog(who, r.options as (EightOption | SnookerOption)[], (o) => {
            dialog = null
            dialogFor = null
            const res = s.decide(o)
            if (!res.ok) console.warn('decision refused', res)
          })
        } else if (phase === 'over' && dialogFor !== 'over' && !modalOpen() && model && ended) {
          dialogFor = 'over'
          dialog = gameOverDialog(ended.name, overResult(g, { ...model, over: ended }), () => {
            dialog = null
            dialogFor = null
            d.restart()
          }, () => {
            dialog = null
            dialogFor = null
            d.mainMenu()
            openStart(choice.kind)
          })
        }
      }
      // the prompt, the call hotspots, the nomination bar
      const rules = s.rules()
      const table = d.table()
      const rect = d.canvas.getBoundingClientRect()
      // the hotspots stay below the scoreboard (on a phone held upright the far corners lie under it)
      const sb = document.getElementById('scoreboard')!
      const top = Math.max(rect.top, sb.hidden ? 0 : sb.getBoundingClientRect().bottom) + 30
      // hotspots only while the call is open (the camera shows the top view then); a pocket behind the camera or
      // outside the picture gets none (it would mirror or be clamped onto other controls)
      // the computer's turn: no person's texts and no hotspots — „Computer denkt …“ while it thinks, then nothing
      const ai = s.aiOwns()
      const call = phase === 'call' && !menu && !ai
        ? {
            chosen: rules?.call ?? null,
            spots: s.callOrder.flatMap((pocket, i) => {
              const c = toThree(table.pockets[pocket]!.c, -table.R, table.R)
              const q = c.clone().project(d.camera)
              if (q.z > 1 || q.z < -1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) return []
              const p = toScreen(d.canvas, d.camera, c)
              return [{ n: i + 1, pocket, x: Math.min(rect.right - 26, Math.max(rect.left + 26, p.x)), y: Math.min(rect.bottom - 26, Math.max(top, p.y)) }]
            }),
          }
        : null
      // online the opponent's turn: whose it is („Bo ist am Zug“), the computer's: „Computer denkt …“ while it thinks
      const ask = {
        phase: phase ?? 'aim',
        zone: s.mode === 'training' ? 'anywhere' : (rules?.zone ?? null),
        call: rules?.call ?? null,
        nomination: rules?.nomination ?? null,
        nominate: !!rules?.nominateDue,
        free: !!rules?.freeBall,
        coarse,
        callOrder: s.callOrder,
      }
      const prompt = menu ? null : ai ? (s.aiThinking ? t('ai.thinking') : t('ai.atTable')) : promptFor(ask)
      const nominate = rules?.nominateDue && !menu && !ai ? { ids: rules.nominatable, chosen: rules.nomination, free: rules.freeBall } : null
      promptShown = !!prompt || !!nominate
      // while calling, the prompt goes to the bottom: the hotspots of the far pockets sit where it would be
      tableUi.render({ prompt, call, nominate, bottom: !!call })
      // ball in hand on a touch screen: the confirm button (shown only in two-step mode, enabled with a valid spot)
      const pc = !menu && !ai ? s.placeConfirm() : { show: false, enabled: false }
      applyPlace(pc.show, pc.enabled)
    },
    canCheat: () => false,
    onAccountChange: () => undefined,
    /** Debug hooks (`?debug=1`). */
    debugState: () => {
      const s = d.session()
      return {
        mode: s.mode,
        kind: s.kind,
        phase: s.phase(),
        menu: d.menuOpen(),
        modals: [...document.querySelectorAll('#modal-root [role=dialog]')].map((e) => e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby')!)?.textContent),
        banner: lastBanner,
        live: announcer.last(),
        names: shownNames(),
        hud: lastModel,
        call: s.rules()?.call ?? null,
        nomination: s.rules()?.nomination ?? null,
        undoable: s.undoable(),
        online: { dialog: dialogFor, overNote: '' },
      }
    },
    debug: {
      /** Starts a game directly (as the start menu's "Play" would). */
      start(kind: GameKind, mode: Mode, n?: [string, string], level?: AiLevel, eightRules?: EightRules): void {
        closeAll()
        if (n) setSettings({ ...settings, names: [cleanName(n[0]), cleanName(n[1])] }, false)
        lastModel = null
        d.start({ kind, mode: localMode(mode), names: settings.names, level: level ?? settings.aiLevel, eightRules: eightRules ?? settings.eightRules })
      },
      /** Puts the game into a pending decision with these options (the dialog opens on the next frame). */
      decision(options: (EightOption | SnookerOption)[]): boolean {
        closeAll()
        dialog = null
        dialogFor = null
        const s = d.session()
        if (!(s.shots instanceof ShotController)) return false
        s.shots.game.rules = { ...s.shots.game.rules, phase: 'decision', options } as Game['rules']
        return true
      },
      /** Ends the game with this winner (the end dialog opens on the next frame). */
      over(winner: 0 | 1): boolean {
        closeAll()
        dialog = null
        dialogFor = null
        const s = d.session()
        if (!(s.shots instanceof ShotController)) return false
        s.shots.game.rules = { ...s.shots.game.rules, phase: 'over', winner } as Game['rules']
        return true
      },
      /** Rule state for screenshots: e.g. groups or snooker scores. */
      rules(patch: Record<string, unknown>, potted: number[] = []): boolean {
        const s = d.session()
        if (!(s.shots instanceof ShotController)) return false
        s.shots.game.rules = { ...s.shots.game.rules, ...patch } as Game['rules']
        for (const b of s.shots.game.world.balls) if (potted.includes(b.id)) b.potted = true
        s.refresh()
        return true
      },
      banner: (text: string) => banner.show(text, 'foul'),
      /** Adds strokes to the pot log (who potted what: the trays), for screenshots. */
      pots(strokes: { shooter: 0 | 1; ids: number[]; foul: boolean }[]): boolean {
        const s = d.session()
        if (!(s.shots instanceof ShotController)) return false
        const log = s.shots.pots
        for (const x of strokes) log.add({ shotNo: 1_000_000 + log.strokes.length, ...x })
        return true
      },
      /** Calls pocket number n (1–6, as on the hotspots). */
      call: (n: number) => {
        const s = d.session()
        const pocket = s.callOrder[n - 1]
        if (pocket !== undefined) s.call(pocket)
      },
      place: (x: number, y: number, stage: 'down' | 'move' | 'up' = 'up') => d.session().debugPlace({ x, y }, stage),
      settings: openSettings,
      /** Switches the sound on or off (as the settings' sound switch does, not saved). */
      sound: (on: boolean) => setSettings({ ...settings, sound: on }, false),
      pause,
    },
  }
}
