import { t, tf, type Key } from '../i18n.ts'
import { openModal, type Modal } from './dialogs.ts'
import { bindLegalLinks, LEGAL_PAGES } from './legal.ts'
import { txt } from './retext.ts'

/** The app's semver (package.json via the Vite `define`); "dev" when run from source. */
export const VERSION: string = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev'
/** The build id baked in by Vite; "dev" when run from source (offline copy, no net module needed). */
const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'

/** Everything the About dialog links to, in one place (pinned by tests/client/about.test.ts). */
export const ABOUT = {
  author: 'Martin Pfeffer',
  source: 'https://github.com/pepperonas/billard',
  project: 'https://github.com/adress556/billiards',
  privacy: LEGAL_PAGES.privacy,
  imprint: LEGAL_PAGES.imprint,
  license: 'https://github.com/pepperonas/billard/blob/main/LICENSE',
  three: 'https://threejs.org',
  polyhaven: 'https://polyhaven.com',
} as const

/** The four link chips: upstream source, this project, privacy and imprint (open as dialogs, legal.ts). */
export const ABOUT_CHIPS: readonly { id: string; key: Key; href: string | null; external: boolean }[] = [
  { id: 'about-source', key: 'about.source', href: ABOUT.source, external: true },
  { id: 'about-project', key: 'about.project', href: ABOUT.project, external: true },
  { id: 'about-privacy', key: 'menu.privacy', href: ABOUT.privacy, external: false },
  { id: 'about-imprint', key: 'menu.imprint', href: ABOUT.imprint, external: false },
]

function link(href: string, text: () => string, external: boolean, cls = ''): HTMLAnchorElement {
  const a = txt(document.createElement('a'), text)
  a.href = href
  if (cls) a.className = cls
  if (external) {
    a.target = '_blank'
    a.rel = 'noopener'
  }
  return a
}

/** Text with `{name}` slots replaced by elements (a link inside a sentence). */
function sentence(text: string, slots: Record<string, HTMLElement>): DocumentFragment {
  const f = document.createDocumentFragment()
  for (const part of text.split(/(\{\w+\})/)) {
    const m = /^\{(\w+)\}$/.exec(part)
    f.append(m && slots[m[1]!] ? slots[m[1]!]! : document.createTextNode(part))
  }
  return f
}

/** „Über die App“: icon, name, version + build, author, tagline, link chips and licences. */
export function aboutDialog(o: { version?: string; build?: string } = {}): Modal {
  const version = o.version ?? VERSION
  const build = o.build ?? BUILD
  const body = document.createElement('div')
  body.className = 'about'
  const head = document.createElement('div')
  head.className = 'about-head'
  const icon = document.createElement('img')
  icon.src = './favicon.svg'
  icon.alt = ''
  icon.width = 64
  icon.height = 64
  icon.className = 'about-icon'
  const ver = document.createElement('p')
  ver.className = 'about-version'
  ver.id = 'about-version'
  txt(ver, () => tf('about.version', { version, build }))
  const by = document.createElement('p')
  by.className = 'about-by'
  txt(by, () => tf('about.madeBy', { name: ABOUT.author }))
  head.append(icon, ver, by)
  const tag = txt(document.createElement('p'), () => t('about.tagline'))
  tag.className = 'about-tagline'
  const chips = document.createElement('nav')
  chips.className = 'about-chips'
  for (const c of ABOUT_CHIPS) {
    if (c.href) {
      const a = link(c.href, () => t(c.key), c.external, 'chip')
      a.id = c.id
      chips.append(a)
    } else {
      const b = txt(document.createElement('button'), () => t(c.key))
      b.type = 'button'
      b.className = 'chip'
      b.id = c.id
      chips.append(b)
    }
  }
  const lic = document.createElement('p')
  lic.className = 'about-license'
  lic.append(
    sentence(t('about.license'), {
      mit: link(ABOUT.license, () => t('about.mit'), true),
      polyhaven: link(ABOUT.polyhaven, () => 'Poly Haven', true),
      three: link(ABOUT.three, () => 'three.js', true),
    }),
  )
  body.append(head, tag, chips, lic)
  bindLegalLinks(chips)
  let m: Modal | null = null
  m = openModal({
    title: () => t('about.title'),
    className: 'menu about-dialog',
    body,
    dismissible: true,
    buttons: [{ label: () => t('settings.done'), primary: true, id: 'about-done', onClick: () => m?.close() }],
    focus: () => document.getElementById('about-source'),
  })
  return m
}
