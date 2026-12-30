import { currentLang, t, type Lang } from '../i18n.ts'
import { isWindowsShell } from '../shell.ts'
import type { PadVendor } from '../input/pad-nav.ts'
import { openModal, type Modal } from './dialogs.ts'
import { padLabels } from './hint.ts'

/**
 * „Anleitung / How to play“ from the start menu: the game and its modes in short sections, „du“, no jargon (or jargon
 * explained in one line). Each section is a `<details>`, the first one open. Every fact here matches the game: the
 * controls follow input/* and the controls help (hint.ts), the rules follow shared/rules (eightball.ts, snooker.ts),
 * the modes follow ui/menu.ts and the online rooms (server/rooms.ts). Controller lines carry glyph placeholders
 * (`{a}`, `{ls}` …, hint.ts `padLabels`), filled with the pad used last.
 */
export type GuideBlock = { p: string } | { ul: string[] }
export type GuideSection = { id: string; title: string; blocks: GuideBlock[] }

const de: GuideSection[] = [
  {
    id: 'about',
    title: 'Worum es geht',
    blocks: [
      { p: 'Mit dem Queue triffst du immer die weiße Kugel. Mit ihr spielst du die farbigen Kugeln in eine der sechs Taschen. Im Training kannst du jeden Stoß in Ruhe ausprobieren.' },
      { p: 'Es gibt zwei Spiele: 8-Ball (die bekannte Kneipenvariante mit Vollen und Halben) und Snooker (Rot und Farben, Punkte zählen). Spielen kannst du mit 2 Spielern an einem Gerät, gegen die KI, online gegen jemand anderen oder allein im Training.' },
      { p: 'Die Kugeln rollen nach echter Physik: Tempo, Effet und Banden wirken wie am Tisch.' },
    ],
  },
  {
    id: 'stroke',
    title: 'So stößt du',
    blocks: [
      { p: 'Maus' },
      {
        ul: [
          'Übers Tuch ziehen: die Queue dreht sich, so zielst du. Mit gedrückter Umschalttaste geht es feiner.',
          'Auf den Spielball drücken, nach hinten ziehen, loslassen: Stoß. Je weiter du ziehst, desto fester.',
          'Zurückschieben, bevor du loslässt: kein Stoß.',
          'Unten rechts: die Scheibe wählt, wo die Queue den Ball trifft (Effet), der Schieber hebt die Queue an. ↺ stellt beides zurück.',
        ],
      },
      { p: 'Finger (Handy, Tablet)' },
      {
        ul: [
          'Wischen: zielen.',
          'Leg einen Finger auf die weiße Kugel, zieh ihn nach hinten und lass los. Je weiter du ziehst, desto kräftiger wird der Stoß. Schiebst du den Finger zurück zur Kugel und lässt los, brichst du ab.',
          'Ein zweiter Finger, der irgendwo liegen bleibt, macht Zielen und Ziehen fein: der erste bewegt dann nur noch ein Zehntel.',
          'Zwei Finger spreizen: zoomen (kurzer Zwei-Finger-Tipp setzt den Zoom zurück).',
        ],
      },
      { p: 'Tastatur' },
      {
        ul: [
          '← →: zielen (mit Umschalttaste fein), ↑ ↓: Queue anheben.',
          'W A S D: Effet, 0: zurück auf die Mitte.',
          'Leertaste halten und loslassen: Stoß. Je länger du hältst, desto fester.',
          'Esc: Pausenmenü.',
        ],
      },
      { p: 'Controller' },
      {
        ul: [
          '{ls} ← →: zielen ({lb} halten: fein).',
          '{rs} ↑ ↓: Kraft stufenlos einstellen ({lb} halten: fein).',
          '{a} antippen: Stoß mit dieser Kraft.',
          '{rb} + {rs}: Effet, {rt}/{lt}: Queue anheben oder senken, {b} / {r3}: zurück.',
          'Steuerkreuz ↑ ↓: Zoom. In Menüs wählt das Steuerkreuz, {a} bestätigt, {b} geht zurück.',
        ],
      },
      { p: 'Ball in Hand heißt: Du darfst den Spielball selbst hinlegen. Zieh ihn an seinen Platz oder tipp dorthin; ein roter Ring zeigt, dass er dort nicht liegen darf. Am Touchscreen verschiebst du ihn zuerst und tippst dann auf „Bestätigen“. Bis zum Stoß kannst du ihn noch einmal umsetzen (lang drücken und ziehen, oder der Knopf „Ball neu setzen“).' },
    ],
  },
  {
    id: 'camera',
    title: 'Kamera, Zoom, Wiederholung',
    blocks: [
      {
        ul: [
          'Kamera: der Knopf oben rechts oder die Taste C wechselt zwischen Zielen (hinter dem Spielball), Oben, TV und vier Zuschauern rund um den Tisch.',
          'Zoom: Mausrad, zwei Finger oder + und −.',
          'Wiederholung: der Knopf oben rechts oder die Taste R zeigt deinen letzten Stoß noch einmal. Eine beliebige Taste oder ein Tippen bricht ab.',
          'Knappe Momente, etwa wenn eine Kugel an der Tasche wackelt, laufen von selbst kurz in Zeitlupe.',
          'Ziellinie: die Taste G schaltet zwischen Kurz, Lang (mit Geisterkugel) und Aus.',
        ],
      },
    ],
  },
  {
    id: 'eight',
    title: '8-Ball',
    blocks: [
      { p: 'Es gibt die Kugeln 1 bis 7 (Volle), 9 bis 15 (Halbe) und die schwarze 8. Ziel: erst alle Kugeln deiner Gruppe versenken, dann die 8.' },
      {
        ul: [
          'Anstoß: Du stößt vom Kopffeld (hinter der Linie) in das Dreieck. Gültig ist er, wenn eine Kugel fällt oder mindestens vier Kugeln eine Bande berühren. Sonst entscheidet der Gegner, wie es weitergeht.',
          'Nach dem Anstoß ist der Tisch offen: Wer zuerst eine Kugel richtig versenkt, bekommt deren Gruppe.',
          'Du bleibst am Tisch, solange du eine Kugel deiner Gruppe versenkst und kein Foul machst.',
          'Die 8: Ist deine Gruppe weg, sagst du vor dem Stoß eine Tasche an (auf die Nummer tippen). Fällt die 8 dort, hast du gewonnen.',
          'Verloren hast du, wenn die 8 zu früh fällt, in die falsche Tasche oder zusammen mit einem Foul.',
        ],
      },
      { p: 'Ein Foul ist ein Fehler. Typisch: Der Spielball fällt in eine Tasche, du triffst zuerst keine Kugel deiner Gruppe, oder nach dem Treffen berührt keine Kugel eine Bande. Nach einem Foul hat der Gegner Ball in Hand auf dem ganzen Tisch.' },
      { p: 'Regeln: Offiziell (WPA) oder Kneipe. Du wählst sie im Startmenü. Sie unterscheiden sich nur beim Anstoß:' },
      {
        ul: [
          'Offiziell: Nach dem Anstoß ist der Tisch immer offen. Fällt die 8 beim Anstoß, kommt sie zurück auf den Tisch, oder es wird neu aufgebaut.',
          'Kneipe: Versenkst du beim Anstoß nur Volle oder nur Halbe, gehört dir diese Gruppe. Fällt die 8 beim Anstoß, hast du sofort gewonnen, mit einem Foul dabei sofort verloren.',
        ],
      },
      { p: 'Chinesisch (CBSA): Das Dreieck hat die 1 auf dem Fußpunkt, die 8 in der Mitte und hinten je eine Volle und eine Halbe. Für Anstoß, Gruppen und Fouls gilt:' },
      {
        ul: [
          'Jeder Fehler beim Anstoß ist ein Foul (keine Kugel gefallen und weniger als vier Banden, Spielball versenkt oder vom Tisch, 8 vom Tisch). Die 8 kommt auf den Fußpunkt zurück; der Gegner wählt: selbst neu anstoßen, dich neu anstoßen lassen oder den Tisch mit Ball in Hand hinter der Kopflinie übernehmen.',
          'Fällt die 8 beim Anstoß ohne Foul, kommt sie zurück und du spielst weiter; mit Foul wird sie nur zurückgesetzt, der Gegner bekommt Ball in Hand hinter der Kopflinie oder spielt den Tisch.',
          'Der Tisch bleibt nach dem Anstoß offen. Die erste Gruppe, die fällt, gehört dir; fallen in einem Stoß beide Gruppen, wählst du deine Gruppe.',
          'Die 8: Ist deine Gruppe weg, versenkst du die 8 in eine beliebige Tasche zum Sieg – keine Tasche ansagen. Zu früh, vom Tisch oder mit einem Foul versenkt verliert.',
          'Drei Fouls in Folge desselben Spielers verlieren das Spiel; nach dem zweiten Foul kommt eine Warnung.',
        ],
      },
    ],
  },
  {
    id: 'snooker',
    title: 'Snooker',
    blocks: [
      { p: 'Snooker wird mit 15 Roten und sechs Farben gespielt. Wer am Ende mehr Punkte hat, gewinnt.' },
      {
        ul: [
          'Punkte: Rot 1, Gelb 2, Grün 3, Braun 4, Blau 5, Rosa 6, Schwarz 7.',
          'Immer im Wechsel: erst eine Rote, dann eine Farbe deiner Wahl, dann wieder eine Rote. Die Farbe kommt danach zurück auf ihren Punkt.',
          'Eine Farbe musst du nicht mehr ansagen: Es zählt die Farbe, die du zuerst triffst.',
          'Sind alle Roten weg, kommen die Farben der Reihe nach: Gelb, Grün, Braun, Blau, Rosa, Schwarz. Jetzt bleiben sie im Loch.',
          'Du bleibst am Tisch, solange du richtig versenkst.',
        ],
      },
      { p: 'Foul: Du triffst die falsche Kugel zuerst, gar keine, oder der Spielball fällt. Dann bekommt der Gegner Punkte, mindestens 4, bei einer höheren Kugel deren Wert. Danach wählt er: selbst weiterspielen oder dich noch einmal spielen lassen.' },
      {
        ul: [
          'Miss: Hast du die richtige Kugel klar verfehlt, darf der Gegner alles zurücklegen lassen, und du spielst noch einmal. Wer dreimal so verfehlt, obwohl die Kugel zu sehen war, verliert.',
          'Free Ball: Kommt der Gegner nach deinem Foul an keine richtige Kugel direkt heran, darf er eine beliebige Farbe als richtige Kugel spielen.',
          'Das Spiel endet, wenn die Schwarze als letzte Kugel fällt. Steht es dann unentschieden, wird die Schwarze noch einmal aufgesetzt.',
        ],
      },
    ],
  },
  {
    id: 'modes',
    title: 'Modi',
    blocks: [
      { p: 'Den Modus wählst du im Startmenü.' },
      {
        ul: [
          '2 Spieler: Ihr spielt abwechselnd am selben Gerät. Jeder behält sein eigenes Effet.',
          'Gegen KI: Im ersten Spiel stößt du an. Die Stärke reicht von Leicht über Mittel und Stark bis Profi. Auf Leicht verfehlt die KI oft, der Profi trifft fast alles und denkt einen Stoß voraus.',
          'Online: „Raum erstellen“ gibt dir einen Code aus sechs Zeichen und einen Link. Schick den Link, oder dein Gegner wählt „Beitreten“ und tippt den Code ein. Wer den Raum erstellt, stößt an. Pro Stoß oder Regelentscheidung hast du fünf Minuten (300 Sekunden). Bei einem Verbindungsabbruch bleibt dein Platz eine Minute frei. Ein Raum ohne Spielaktionen wird nach sechs Minuten geschlossen.',
          'Training: freie Stöße ohne Regeln. „Zurück“ nimmt einen Stoß zurück, „Aufstellen“ baut neu auf, Kugeln verschiebst du mit langem Drücken oder Alt-Ziehen.',
        ],
      },
    ],
  },
  {
    id: 'tips',
    title: 'Tipps',
    blocks: [
      {
        ul: [
          'Lieber sanft stoßen: Ein ruhiger Stoß bringt die Kugel sicherer ins Loch.',
          'Die Geisterkugel (Taste G) zeigt, wo dein Spielball die Kugel treffen muss.',
          'Unten getroffen (Effet unten) läuft der Spielball zurück, oben getroffen rollt er nach.',
          'Schau dir mit der Kamera „Oben“ den ganzen Tisch an, bevor du zielst.',
          'Alle Tasten findest du jederzeit im Pausenmenü unter „Bedienung“.',
          'Das Spiel lässt sich als App installieren und läuft dann auch offline gegen den Computer.',
        ],
      },
    ],
  },
]

const en: GuideSection[] = [
  {
    id: 'about',
    title: 'What it is about',
    blocks: [
      { p: 'Billiards at a real table, right in your browser: you strike the white cue ball to send the other balls into the six pockets.' },
      { p: 'There are two games: 8-ball (the well-known pub game with solids and stripes) and snooker (reds and colours, points count). You can play 2 players on one device, against the AI, online against someone else, or on your own in practice.' },
      { p: 'The balls roll with real physics: speed, spin and cushions behave as at a table.' },
    ],
  },
  {
    id: 'stroke',
    title: 'How to strike',
    blocks: [
      { p: 'Mouse' },
      {
        ul: [
          'Drag across the cloth: the cue turns, that is how you aim. Hold Shift for finer aim.',
          'Press on the cue ball, pull back, let go: strike. The further you pull, the harder.',
          'Push back before you let go: no stroke.',
          'Bottom right: the disc chooses where the cue hits the ball (spin), the slider raises the cue. ↺ resets both.',
        ],
      },
      { p: 'Fingers (phone, tablet)' },
      {
        ul: [
          'Swipe: aim.',
          'Put a finger on the cue ball, pull it back and let go. The further you pull, the harder the stroke. Push the finger back to the ball and let go to cancel.',
          'A second finger resting anywhere makes aiming and pulling fine: the first one then moves only a tenth as much.',
          'Spread two fingers: zoom (two-finger tap resets zoom).',
        ],
      },
      { p: 'Keyboard' },
      {
        ul: [
          '← →: aim (with Shift: fine), ↑ ↓: raise the cue.',
          'W A S D: spin, 0: back to the centre.',
          'Hold Space and let go: strike. The longer you hold, the harder.',
          'Esc: pause menu.',
        ],
      },
      { p: 'Controller' },
      {
        ul: [
          '{ls} ← →: aim (hold {lb}: fine).',
          '{rs} ↑ ↓: set the power smoothly (hold {lb}: fine).',
          'Tap {a}: strike with that power.',
          '{rb} + {rs}: spin, {rt}/{lt}: raise or lower the cue, {b} / {r3}: reset.',
          'D-pad ↑ ↓: zoom. In menus the D-pad chooses, {a} confirms, {b} goes back.',
        ],
      },
      { p: 'Ball in hand means you may place the cue ball yourself. Drag it to its spot or tap there; a red ring shows it may not lie there. On a touch screen, drag it into place first and then tap “Confirm”. Until you strike you can move it again (press and hold, then drag, or the “Move cue ball” button).' },
    ],
  },
  {
    id: 'camera',
    title: 'Camera, zoom, replay',
    blocks: [
      {
        ul: [
          'Camera: the button top right or the key C switches between Aim (behind the cue ball), Top, TV and four spectators round the table.',
          'Zoom: mouse wheel, two fingers or + and −.',
          'Replay: the button top right or the key R shows your last stroke again. Any key or a tap skips it.',
          'Close moments, such as a ball rattling in a pocket, play in slow motion by themselves.',
          'Aiming guide: the key G switches between short, full (with ghost ball) and off.',
        ],
      },
    ],
  },
  {
    id: 'eight',
    title: '8-ball',
    blocks: [
      { p: 'There are the balls 1 to 7 (solids), 9 to 15 (stripes) and the black 8. The goal: pot all balls of your group first, then the 8.' },
      {
        ul: [
          'The break: you strike from the kitchen (behind the line) into the rack. It is legal if a ball drops or at least four balls touch a cushion. Otherwise your opponent decides how to go on.',
          'After the break the table is open: whoever first pots a ball properly gets its group.',
          'You stay at the table as long as you pot a ball of your group and make no foul.',
          'The 8: once your group is gone, you call a pocket before the stroke (tap its number). If the 8 drops there, you win.',
          'You lose if the 8 drops too early, into the wrong pocket, or together with a foul.',
        ],
      },
      { p: 'A foul is a mistake. Typical ones: the cue ball drops into a pocket, you hit no ball of your group first, or after the contact no ball touches a cushion. After a foul your opponent has ball in hand anywhere on the table.' },
      { p: 'Rules: official (WPA) or pub. You choose them in the start menu. They only differ on the break:' },
      {
        ul: [
          'Official: after the break the table is always open. If the 8 drops on the break, it goes back on the table, or the balls are racked again.',
          'Pub: if you pot only solids or only stripes on the break, that group is yours. If the 8 drops on the break, you win at once; with a foul at the same time you lose at once.',
        ],
      },
      { p: 'Chinese (CBSA): the rack has the 1 on the foot spot, the 8 in the middle and one solid and one stripe on the back corners. For the break, the groups and fouls:' },
      {
        ul: [
          'Any mistake on the break is a foul (no ball potted and fewer than four cushions, cue ball potted or off the table, 8 off the table). The 8 goes back on the foot spot; your opponent chooses: break again himself, make you break again, or take the table with ball in hand behind the head string.',
          'If the 8 drops on the break without a foul, it goes back and you play on; with a foul it is only re-spotted and your opponent gets ball in hand behind the head string or plays the table.',
          'The table stays open after the break. The first group to drop is yours; if both groups drop in one shot, you choose your group.',
          'The 8: once your group is gone, pot the 8 in any pocket to win – no pocket call. Too early, off the table or together with a foul loses.',
          'Three fouls in a row by the same player lose the frame; a warning comes after the second foul.',
        ],
      },
    ],
  },
  {
    id: 'snooker',
    title: 'Snooker',
    blocks: [
      { p: 'Snooker is played with 15 reds and six colours. Whoever has more points at the end wins.' },
      {
        ul: [
          'Points: red 1, yellow 2, green 3, brown 4, blue 5, pink 6, black 7.',
          'Always in turn: first a red, then a colour of your choice, then a red again. The colour goes back on its spot afterwards.',
          'There is nothing to nominate: the colour you hit first counts.',
          'Once all reds are gone, the colours come in order: yellow, green, brown, blue, pink, black. Now they stay down.',
          'You stay at the table as long as you pot correctly.',
        ],
      },
      { p: 'Foul: you hit the wrong ball first, no ball at all, or the cue ball drops. Then your opponent gets points, at least 4, or the value of a higher ball involved. Then they choose: play on themselves or make you play again.' },
      {
        ul: [
          'Miss: if you clearly missed the right ball, your opponent may have everything put back and you play again. Whoever misses like that three times while the ball was in sight loses.',
          'Free ball: if after your foul your opponent cannot hit a right ball directly, they may play any colour as the right ball.',
          'The frame ends when the black drops as the last ball. If the score is level then, the black is put back once more.',
        ],
      },
    ],
  },
  {
    id: 'modes',
    title: 'Modes',
    blocks: [
      { p: 'You choose the mode in the start menu.' },
      {
        ul: [
          '2 Players: you take turns on the same device. Each keeps their own spin.',
          'Vs AI: you break in the first frame. The level goes from Easy through Medium and Hard to Pro. Easy misses often, Pro hits almost everything and thinks a stroke ahead.',
          'Online: “Create room” gives you a code of six characters and a link. Send the link, or your opponent chooses “Join” and types the code. Whoever creates the room breaks. You have five minutes (300 seconds) per shot or rule decision. If you lose your connection, you have a minute to return. A room with no play activity closes after six minutes.',
          'Practice: free strokes without rules. “Undo” takes a stroke back, “Re-rack” sets up again, and you move balls with a long press or Alt-drag.',
        ],
      },
    ],
  },
  {
    id: 'tips',
    title: 'Tips',
    blocks: [
      {
        ul: [
          'Strike gently: a calm stroke sends the ball into the pocket more safely.',
          'The ghost ball (key G) shows where your cue ball has to meet the ball.',
          'Hit low (spin at the bottom) and the cue ball comes back; hit high and it follows through.',
          'Look at the whole table with the Top camera before you aim.',
          'Every key is listed in the pause menu under “Controls”.',
          'The game can be installed as an app and then also plays offline against the computer.',
        ],
      },
    ],
  },
]

const zh: GuideSection[] = [
  {
    id: 'about',
    title: '游戏简介',
    blocks: [
      { p: '球杆永远先击中白球，再用白球把彩球送进六个袋口。训练模式里你可以从容地练习每一杆。' },
      { p: '游戏有两种：8 球（大家熟悉的酒吧玩法，分全色和花色）和斯诺克（红球与彩球，比拼分数）。可以同机两人对战、对战电脑、在线对战，或独自训练。' },
      { p: '球按真实物理滚动：速度、加塞和库边的作用都和真实球桌一样。' },
    ],
  },
  {
    id: 'stroke',
    title: '出杆方法',
    blocks: [
      { p: '鼠标' },
      {
        ul: [
          '在球布上拖动：球杆转动，这就是瞄准。按住 Shift 可精细瞄准。',
          '按住白球向后拖动，松手：出杆。拖得越远，力度越大。',
          '松手前把球推回去：不出杆。',
          '右下角：圆盘选择球杆击球点（加塞），滑块升降球杆。↺ 可把两者重置。',
        ],
      },
      { p: '手指（手机、平板）' },
      {
        ul: [
          '滑动：瞄准。',
          '手指按住白球，向后拖动后松手。拖得越远，出杆越重。把手指推回白球再松手可取消。',
          '另一根手指放在任意位置不动，瞄准和拖动就会变精细：第一根手指只移动原来的十分之一。',
          '双指拉开：缩放（双指轻点一次恢复默认缩放）。',
        ],
      },
      { p: '键盘' },
      {
        ul: [
          '← →：瞄准（按住 Shift 精细），↑ ↓：升降球杆。',
          'W A S D：加塞，0：回到中心。',
          '按住空格，松手：出杆。按得越久，力度越大。',
          'Esc：暂停菜单。',
        ],
      },
      { p: '手柄' },
      {
        ul: [
          '{ls} ← →：瞄准（按住 {lb}：精细）。',
          '{rs} ↑ ↓：无级调节力度（按住 {lb}：精细）。',
          '轻点 {a}：按当前力度出杆。',
          '{rb} + {rs}：加塞，{rt}/{lt}：升降球杆，{b} / {r3}：重置。',
          '方向键 ↑ ↓：缩放。菜单里方向键选择，{a} 确认，{b} 返回。',
        ],
      },
      { p: '自由球（任意摆放）指你可以自己摆放白球。拖动白球或轻点目标位置；红圈表示该处不能摆放。手机触屏上先拖到位置，再点“确定”。出杆前可以再挪动（长按后拖动，或按“重新摆放白球”按钮）。' },
    ],
  },
  {
    id: 'camera',
    title: '视角、缩放、回放',
    blocks: [
      {
        ul: [
          '视角：右上角按钮或 C 键，可在瞄准（白球后方）、上方、电视和桌旁四个观众视角之间切换。',
          '缩放：鼠标滚轮、双指或 + 和 −。',
          '回放：右上角按钮或 R 键，重放你上一杆。任意按键或点击可跳过。',
          '紧张时刻，比如球在袋口摇晃时，会自动短暂慢放。',
          '瞄准线：G 键在短、长（带幽灵球）和关闭之间切换。',
        ],
      },
    ],
  },
  {
    id: 'eight',
    title: '8 球',
    blocks: [
      { p: '球有 1 到 7 号（全色）、9 到 15 号（花色）和黑色 8 号。目标：先打完自己那组球，再打 8 号。' },
      {
        ul: [
          '开球：从开球区（开球线后方）向三角堆开球。若有球落袋，或至少四颗球碰到库边，开球有效；否则由对手决定如何继续。',
          '开球后球桌保持开放：谁先正确落袋一颗球，就获得该球所属的组。',
          '只要正确落袋自己的球且不犯规，就可以继续击球。',
          '8 号球（美式/酒吧八球）：自己的组打完后，出杆前先报袋（轻点袋口编号）。8 号落入所报袋口即获胜。',
          '若 8 号提前落袋、落错袋口，或与犯规同时发生，则落败。',
        ],
      },
      { p: '犯规就是失误。常见情况：白球落袋、先碰到的不是自己组的球，或击球后没有任何球碰库。犯规后对手可以在全桌任意摆放白球（自由球）。' },
      { p: '规则：美式八球（WPA 规则）或酒吧休闲规则。在开始菜单选择，两者只差在开球上：' },
      {
        ul: [
          'WPA 规则：开球后球桌总是开放。开球时 8 号落袋，则重新摆上，或重新开球。',
          '酒吧规则：开球时只落全色或只落花色，该组归你。开球时 8 号落袋即直接获胜；同时犯规则直接落败。',
        ],
      },
      { p: '中式八球（CBSA 规则）：摆球时 1 号在置球点、8 号在第三排中间、两个底角一全一花。开球、定组与犯规如下：' },
      {
        ul: [
          '开球必须有目标球落袋，或至少 4 颗目标球碰库；否则算开球犯规。开球犯规（未达标、白球落袋或落台、8 号落台）时，8 号自动重置到置球点，对手可选：自己重新开球、要求原开球方重新开球，或接受台面并获线后自由球。',
          '开球进 8 号不算输：无犯规时 8 号重置到置球点，开球方继续击球；同时犯规时 8 号同样重置，白球仍在台上则对手可选线后自由球或接受台面，白球落袋或落台则直接获线后自由球。',
          '开球后球桌保持开放，开球进球不定组；之后第一次合法进球确定球组。若同一杆同时打进全色和花色，由击球方选择自己的球组。',
          '8 号无需报袋：清完本组球后合法打进任意袋口即获胜；提前进 8 号、8 号落台或打进 8 号同时犯规（开球除外）判负。',
          '同一球员连续三次犯规直接判负本局，第二次犯规后会收到警告；该球员下一次合法且不犯规的击球后，犯规计数清零。',
        ],
      },
    ],
  },
  {
    id: 'snooker',
    title: '斯诺克',
    blocks: [
      { p: '斯诺克用 15 颗红球和六种彩球进行，最终分数高者获胜。' },
      {
        ul: [
          '分值：红球 1 分，黄球 2 分，绿球 3 分，棕球 4 分，蓝球 5 分，粉球 6 分，黑球 7 分。',
          '始终交替进行：先打一颗红球，再打一颗自选彩球，然后又是红球。彩球落袋后放回自己的置球点。',
          '斯诺克无需报彩球：第一颗碰到的彩球自动生效。',
          '红球打完后，彩球按顺序上场：黄、绿、棕、蓝、粉、黑。此时落袋的球不再摆回。',
          '只要正确落袋，就可以继续击球。',
        ],
      },
      { p: '犯规：先碰到错误的球、没碰到任何球，或白球落袋。对手获得分数，至少 4 分；涉及更高分值的球则按该球分值计。之后由对手选择：自己继续，或让你重打。' },
      {
        ul: [
          'Miss 规则：明显打错目标球时，对手可以要求把所有球摆回原位，由你重打。若目标球可见却连续三次打错，判负。',
          '斯诺克自由球：对手因你的犯规无法直接打到正确的球时，可以任选一种颜色作为目标球来打。',
          '黑球作为最后一颗球落袋时本局结束。若此时比分平局，则重新摆放黑球再决胜负。',
        ],
      },
    ],
  },
  {
    id: 'modes',
    title: '游戏模式',
    blocks: [
      { p: '模式在开始菜单中选择。' },
      {
        ul: [
          '双人对战：同一设备上轮流击球，每人保留自己的加塞设置。',
          '对战电脑：第一局由你开球。难度从新手、业余、进阶到高手。新手经常打偏，高手几乎百发百中，且会预判一杆。',
          '在线对战：“创建房间”会给出 6 位房间码和链接。把链接发给对方，或让对手选“加入房间”并输入房间码。创建者开球。每杆或每次规则判罚有 5 分钟（300 秒）时限。连接中断后有一分钟时间回到房间。房间 6 分钟内无任何对局活动会自动关闭。',
          '训练模式：无规则自由击球。“上一步”撤回一杆，“重新摆球”重新摆放，长按或 Alt 拖动可移动球。',
        ],
      },
    ],
  },
  {
    id: 'tips',
    title: '实用技巧',
    blocks: [
      {
        ul: [
          '出杆轻柔一些：平静的出杆更容易让球稳稳落袋。',
          '幽灵球（G 键）显示白球需要在哪里撞击目标球。',
          '击球点偏低（低杆）白球会回缩，击球点偏高（高杆）白球会跟进。',
          '瞄准前先用“上方”视角看清整张球桌。',
          '暂停菜单的“操作”里列出了全部按键。',
          '游戏可以安装为应用，之后也能离线与电脑对局。',
        ],
      },
    ],
  },
]

export const GUIDE: Record<Lang, GuideSection[]> = { zh, de, en }

/** `{a}`, `{ls}` … filled with a pad vendor's glyphs (unknown names stay as they are). */
export const fillGlyphs = (s: string, v: PadVendor): string => {
  const g = padLabels(v) as Record<string, string>
  return s.replace(/\{(\w+)\}/g, (m, k: string) => g[k] ?? m)
}

/** The guide dialog: sections as `<details>` (the first open), Escape or „Fertig“ closes it and gives the focus back. */
export function guideDialog(vendor: () => PadVendor = () => 'xbox', lang: Lang = currentLang(), tour?: () => void): Modal {
  const body = document.createElement('div')
  body.className = 'guide'
  // the controls as short videos, first: most questions are „how do I strike?“
  // the videos are German only, so the entry is hidden in the Chinese UI — and the P7a Windows shell ships no
  // videos at all, so it hides the entry in every language
  if (tour && !isWindowsShell() && lang !== 'zh') {
    const b = document.createElement('button')
    b.type = 'button'
    b.id = 'guide-tour'
    b.className = 'btn primary guide-tour'
    b.textContent = `▶  ${t('tour.open')}`
    b.addEventListener('click', tour)
    body.append(b)
  }
  GUIDE[lang].forEach((s, i) => {
    const d = document.createElement('details')
    d.className = 'guide-section'
    d.dataset.section = s.id
    if (i === 0) d.open = true
    const sum = document.createElement('summary')
    sum.textContent = s.title
    d.append(sum)
    const inner = document.createElement('div')
    inner.className = 'guide-inner'
    for (const b of s.blocks) {
      if ('p' in b) {
        const p = document.createElement('p')
        // a one-line block before a list is that list's label (Mouse, Keyboard …)
        if (!/[.:!?。！？]$/.test(b.p)) p.className = 'guide-label'
        p.textContent = fillGlyphs(b.p, vendor())
        inner.append(p)
      } else {
        const ul = document.createElement('ul')
        for (const l of b.ul) {
          const li = document.createElement('li')
          li.textContent = fillGlyphs(l, vendor())
          ul.append(li)
        }
        inner.append(ul)
      }
    }
    d.append(inner)
    body.append(d)
  })
  let m: Modal | null = null
  m = openModal({
    title: () => t('guide.title'),
    className: 'menu guide-dialog',
    body,
    dismissible: true,
    buttons: [{ label: () => t('settings.done'), primary: true, id: 'guide-done', onClick: () => m?.close() }],
    focus: () => body.querySelector<HTMLElement>('#guide-tour') ?? body.querySelector('summary'),
  })
  return m
}
