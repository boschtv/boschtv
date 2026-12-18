// Builds src/gen and public/gen from the Android app's resources. Run: npm run gen
// Safe to run again and again: a file is only written when its content changes.
import { generateAssets } from './gen/assets.mjs'
import { generateEmoji } from './gen/emoji.mjs'
import { generateFonts } from './gen/fonts.mjs'
import { generateIcons } from './gen/icons.mjs'
import { generateStrings } from './gen/strings.mjs'
import { generateTheme } from './gen/theme.mjs'

try {
  const results = []
  const strings = generateStrings(); results.push(strings)
  const theme = generateTheme(); results.push(theme)
  results.push(generateIcons())
  results.push(generateAssets())
  results.push(generateEmoji())
  results.push(generateFonts(theme.weights, theme.types))
  for (const r of results) for (const l of r.lines) console.log(l)
  console.log(results.some((r) => r.changed) ? 'gen: files written' : 'gen: nothing changed')
} catch (e) {
  if (e.name === 'GenError') { console.error(`gen failed: ${e.message}`); process.exit(1) }
  throw e
}
