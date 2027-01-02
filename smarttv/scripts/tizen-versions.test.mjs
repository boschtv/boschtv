import { expect, it } from 'vitest'
import { scriptsOf, throughStarter } from './tizen-versions.mjs'

it('fonts are asked for through the starter', () => {
  expect(throughStarter('src:url(`+new URL(`../gen/fonts/a-400.woff2`,o.meta.url).href+`)')).toBe('src:url(`+boschtvStarter.file(`gen/fonts/a-400.woff2`)+`)')
  expect(() => throughStarter('new URL(`../a.png`,o.meta.url).href')).toThrow('would not find')
  expect(throughStarter('o.meta.url),n=new URL(x,location.href)')).toBe('o.meta.url),n=new URL(x,location.href)')
})

it('the page loads the starter instead of the app', () => {
  const html = '<body><script id="vite-legacy-polyfill" src="./assets/p.js"></script><script id="vite-legacy-entry" data-src="./assets/i.js">System.import(1)</script></body>'
  expect(scriptsOf(html)).toEqual({ polyfills: 'assets/p.js', entry: 'assets/i.js', page: '<body><script src="files.js"></script><script src="boot.js"></script></body>' })
  expect(() => scriptsOf('<body></body>')).toThrow('two scripts')
})
