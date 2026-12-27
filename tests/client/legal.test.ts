import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LEGAL_PAGES, legalContent, legalDocOf } from '../../client/src/ui/legal.ts'
import { LEGAL_LINKS } from '../../client/src/ui/menu.ts'
import { ABOUT_CHIPS } from '../../client/src/ui/about.ts'

const ROOT = join(__dirname, '../..')
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')
const PRIVACY = read('client/public/datenschutz.html')
const IMPRINT = read('client/public/impressum.html')

describe('legalContent (the dialog shows the page’s <main>)', () => {
  const page = (main: string) => `<!doctype html><html><head><title>x</title></head><body><header>outside</header><main class="m">${main}</main><footer>after</footer></body></html>`

  it('takes the <h1> as the title, the rest of <main> as the body, nothing outside <main>', () => {
    const c = legalContent(page('<h1>Impressum <em>&amp;</em> mehr</h1><p>Text</p>'))
    expect(c.title).toBe('Impressum & mehr')
    expect(c.body).toBe('<p>Text</p>')
    expect(c.body).not.toContain('outside')
    expect(c.body).not.toContain('after')
  })

  it('removes every page-only element (the way back) and keeps the rest', () => {
    const c = legalContent(page('<a class="back page-only" href="./">← Zurück</a><h1>T</h1><p>keep</p><p class="dim page-only"><a href="./">Zurück</a> · <a href="./x.html">x</a></p><p class="dim">also</p>'))
    expect(c.body).toBe('<p>keep</p><p class="dim">also</p>')
  })

  it('moves the headings one level down (the dialog’s own title is the <h2>)', () => {
    const c = legalContent(page('<h1>T</h1><h2 id="a">One</h2><section><h2>Two</h2><h3>Three</h3></section>'))
    expect(c.body).toBe('<h3 id="a">One</h3><section><h3>Two</h3><h4>Three</h4></section>')
  })

  it('throws on a page without <main> or <h1>', () => {
    expect(() => legalContent('<body><h1>T</h1></body>')).toThrow(/main/)
    expect(() => legalContent(page('<p>no title</p>'))).toThrow(/h1/)
  })

  it('the real privacy page: Chinese title and sections, no way back, the imprint linked on this site, no old domain', () => {
    const c = legalContent(PRIVACY)
    expect(c.title).toBe('隐私说明')
    expect(c.body).toContain('<h3>1. 纯本地单机游戏</h3>')
    expect(c.body).toContain('<h3>2. 本地保存的数据</h3>')
    expect(c.body).toContain('<h3>3. 站点托管</h3>')
    expect(c.body).toContain('<h3>4. 外部链接</h3>')
    expect(c.body).toContain('<h3>5. 如何删除数据</h3>')
    expect(c.body).toContain('<h3>6. 联系方式</h3>')
    for (const s of ['localStorage', 'Cache Storage', 'GitHub Pages', 'GitHub 隐私声明', 'https://github.com/adress556/billiards/issues', '更新日期：2026-12-27']) {
      expect(c.body, s).toContain(s)
    }
    expect(c.body).not.toMatch(/返回游戏|<h1|<h2|page-only/)
    expect(PRIVACY).toContain('<a href="./impressum.html">开源与版权说明</a>')
    for (const s of ['celox.io', 'Google', 'PayPal', 'Cookie 仅', 'online']) expect(PRIVACY, s).not.toContain(s)
  })

  it('the real attribution page: Chinese title and sections, upstream author and licence, no personal data left', () => {
    const c = legalContent(IMPRINT)
    expect(c.title).toBe('开源与版权说明')
    for (const h of ['1. 项目来源与许可', '2. 我们的修改', '3. 第三方组件与素材', '4. 免责声明', '5. 联系方式']) {
      expect(c.body, h).toContain(`<h3>${h}</h3>`)
    }
    for (const s of [
      'Martin Pfeffer',
      'pepperonas/billard',
      'MIT License',
      'https://github.com/adress556/billiards',
      'three.js',
      'Poly Haven',
      'CC0',
      '按“原样”提供',
      'https://github.com/adress556/billiards/issues',
      '更新日期：2026-12-27',
    ]) {
      expect(c.body, s).toContain(s)
    }
    expect(c.body).not.toMatch(/返回游戏|page-only/)
    for (const s of ['celox.io', 'Flughafenstraße', '12053 Berlin', 'mailto:', 'tel:', '16/470/02351', 'Finanzamt', 'PayPal', 'Datenschutz']) {
      expect(IMPRINT, s).not.toContain(s)
    }
  })
})

describe('the two standalone pages look the same', () => {
  const head = (html: string) =>
    [...html.matchAll(/<(?:link|meta)\b[^>]*>/g)]
      .map((m) => m[0])
      .filter((t) => !/^<meta name="description"/.test(t) && !/^<link rel="canonical"/.test(t))
  it('the same head (legal.css, favicons, theme colour, viewport) and a way back to the start menu', () => {
    expect(head(IMPRINT)).toEqual(head(PRIVACY))
    for (const html of [PRIVACY, IMPRINT]) {
      expect(html).toContain('<link rel="stylesheet" href="./legal.css" />')
      expect(html).toContain('<link rel="icon" href="./favicon.svg" type="image/svg+xml" />')
      expect(html).toMatch(/<a class="back page-only" href="\.\/">← 返回游戏<\/a>/)
      expect(html).toContain('<html lang="zh-CN">')
      expect(html).toContain('<meta name="description"')
    }
    expect(PRIVACY).toContain('<title>隐私说明 – 台球</title>')
    expect(IMPRINT).toContain('<title>开源与版权说明 – 台球</title>')
    expect(PRIVACY).toContain('<link rel="canonical" href="https://adress556.github.io/billiards/datenschutz.html" />')
    expect(IMPRINT).toContain('<link rel="canonical" href="https://adress556.github.io/billiards/impressum.html" />')
  })
})

describe('legal links', () => {
  it('legalDocOf knows both pages in every spelling, nothing else', () => {
    for (const h of ['./datenschutz.html', 'datenschutz.html', '/datenschutz.html']) expect(legalDocOf(h)).toBe('privacy')
    for (const h of ['./impressum.html', 'impressum.html', '/impressum.html']) expect(legalDocOf(h)).toBe('imprint')
    for (const h of [null, './', 'https://celox.io/impressum', './impressum.html#x', 'mailto:a@b.c', './agb.html']) expect(legalDocOf(h)).toBeNull()
  })

  it('the start menu footer and the about chips link both pages of this site, which the dialogs open', () => {
    expect(LEGAL_PAGES).toEqual({ privacy: './datenschutz.html', imprint: './impressum.html' })
    expect(LEGAL_LINKS.map((l) => [l.id, l.key, l.href])).toEqual([['menu-privacy', 'menu.privacy', './datenschutz.html'], ['menu-imprint', 'menu.imprint', './impressum.html']])
    const chips = ABOUT_CHIPS.filter((c) => legalDocOf(c.href)).map((c) => [c.id, legalDocOf(c.href), c.external])
    expect(chips).toEqual([['about-privacy', 'privacy', false], ['about-imprint', 'imprint', false]])
  })
})
