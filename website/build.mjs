// Builds the website into dist/: the landing page, and one page per install guide from docs/install/*.md.
// lg.json goes along, because a deploy replaces the whole site and LG TVs read that file from it.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Marked } from 'marked'

const here = fileURLToPath(new URL('.', import.meta.url))
const docs = here + '../docs/install/'
const dist = here + 'dist/'

export const GUIDES = {
  'google-tv': { name: 'Google TV', title: 'Install BoschTV on Google TV and Android TV' },
  lg: { name: 'LG', title: 'Install BoschTV on an LG TV' },
  samsung: { name: 'Samsung', title: 'Install BoschTV on a Samsung TV' },
  desktop: { name: 'Computer', title: 'Install BoschTV on a Mac, Windows or Linux computer' },
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The id GitHub gives a heading, so the guides' own #links work here too. */
export const slug = (text) =>
  text.toLowerCase().replace(/<[^>]+>|&[a-z]+;|[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')

/** Links between the files of docs/install become links between pages; other files of the repo open on GitHub. */
export const link = (href) => {
  if (/^(https?:|#|mailto:)/.test(href)) return href
  const [, file, hash = ''] = href.match(/^([^#]*)(#.*)?$/)
  const guide = file.replace(/\.md$/, '')
  if (guide in GUIDES) return `../${guide}/${hash}`
  if (file === 'README.md') return '../../#install'
  return new URL(href, 'https://github.com/boschtv/boschtv/blob/main/docs/install/').href
}

/** Some releases are for Google TV only, and then "latest" has no files for the other devices. lg.json changes only in a
 *  release that has them all, so its version is the one to download from. Google TV keeps "latest". */
export const pin = (html, version) =>
  html.replace(/(boschtv\/boschtv\/releases\/)latest\/download\/(?!boschtv\.apk)/g, `$1download/v${version}/`)

export function render(markdown) {
  const sections = []
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens)
        if (depth === 1) return '' // the page has its own title
        const id = slug(html)
        if (depth === 2) sections.push({ id, html: html.replace(/<[^>]+>/g, '') })
        return `<h${depth} id="${id}">${html}</h${depth}>\n`
      },
      link({ href, tokens }) {
        return `<a href="${escape(link(href))}">${this.parser.parseInline(tokens)}</a>`
      },
    },
  })
  const html = marked.parse(markdown).replace(/<table>/g, '<div class="table"><table>').replace(/<\/table>/g, '</table></div>')
  return { html, sections }
}

export async function build() {
  await rm(dist, { recursive: true, force: true })
  await cp(here + 'public', dist, { recursive: true })
  const list = JSON.parse(await readFile(docs + 'lg.json', 'utf8'))
  const version = list.packages[0].manifest.version
  const fill = (template, values) =>
    template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!(key in values)) throw new Error(`no value for {{${key}}}`)
      return values[key]
    })

  await writeFile(dist + 'lg.json', JSON.stringify(list, null, 4) + '\n')
  for (const file of ['style.css', 'page.js', 'site.js']) await cp(here + 'src/' + file, dist + file)
  for (const page of ['index.html', '404.html'])
    await writeFile(dist + page, pin(await readFile(here + 'src/' + page, 'utf8'), version))

  await mkdir(dist + 'credits')
  await cp(here + 'src/credits.html', dist + 'credits/index.html')

  const template = await readFile(here + 'src/guide.html', 'utf8')
  for (const [id, guide] of Object.entries(GUIDES)) {
    const { html, sections } = render(await readFile(`${docs}${id}.md`, 'utf8'))
    await mkdir(`${dist}install/${id}`, { recursive: true })
    await writeFile(
      `${dist}install/${id}/index.html`,
      fill(template, {
        id,
        title: escape(guide.title),
        content: pin(html, version),
        sections: sections.map((s) => `<li><a href="#${s.id}">${s.html}</a></li>`).join('\n'),
        guides: Object.entries(GUIDES)
          .map(([other, g]) => `<a href="../${other}/"${other === id ? ' aria-current="page"' : ''}>${g.name}</a>`)
          .join('\n'),
      }),
    )
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build()
