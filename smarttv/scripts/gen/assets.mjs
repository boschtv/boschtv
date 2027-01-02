// Profile avatars (app/src/main/assets/avatars) -> public/gen/avatars, listed in src/gen/assets.ts.
// app/src/main/assets/icons is private and is never read here.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { GenError, HEADER, genDir, publicGen, read, repo, writeIfChanged } from './util.mjs'

export function generateAssets() {
  const src = join(repo, 'app/src/main/assets/avatars')
  if (!existsSync(src)) throw new GenError(src, 0, 'avatar folder not found')
  const out = join(publicGen, 'avatars')
  const wanted = new Set()
  const ids = []
  let changed = false
  for (const style of readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    for (const f of readdirSync(join(src, style)).sort()) {
      if (!/^\d+\.svg$/.test(f)) throw new GenError(join(src, style, f), 0, 'unexpected file in the avatar folder')
      const dest = join(out, style, f)
      wanted.add(dest)
      changed = writeIfChanged(dest, readFileSync(join(src, style, f))) || changed
      ids.push(`${style}/${f.replace(/\.svg$/, '')}`)
    }
  }
  // The licences of the designs travel with them.
  for (const f of readdirSync(join(repo, 'licenses')).filter((n) => /^dicebear-.*\.txt$/.test(n))) {
    const dest = join(out, 'licenses', f)
    wanted.add(dest)
    changed = writeIfChanged(dest, readFileSync(join(repo, 'licenses', f))) || changed
  }
  // Remove what no longer exists in the Android tree.
  const prune = (dir) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) prune(p)
      else if (!wanted.has(p)) { rmSync(p); changed = true }
    }
  }
  prune(out)

  const ts = HEADER +
    `import { ownFile } from '../kit/ownFile'\n` +
    `/** Illustrated profile avatars, "<style>/<nn>" (the part after "art:" in a stored avatar). */\n` +
    `export const avatarArt: readonly string[] = ${JSON.stringify(ids)}\n` +
    `/** Where an avatar's drawing is. */\n` +
    `export const avatarUrl = (id: string): string => ownFile(\`gen/avatars/\${id}.svg\`)\n`
  changed = writeIfChanged(join(genDir, 'assets.ts'), ts) || changed
  return { lines: [`assets: ${ids.length} avatars in ${new Set(ids.map((i) => i.split('/')[0])).size} styles`], changed }
}
