// Fails when a source map of the app could be read from outside, or when the server would miss one (apps/server/src/source-lines.ts).
const assert = require('node:assert/strict')
const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = function checkMaps(dist) {
  const web = join(dist, 'web')
  const files = readdirSync(web, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  for (const { parentPath, name } of files) {
    const path = join(parentPath, name)
    assert.equal(name.endsWith('.map'), false, 'Source map in the public folder: ' + path)
    if (!/\.(js|css|html|json|svg|webmanifest)$/.test(name)) continue
    assert.equal(/sourceMappingURL|\.(js|css)\.map\b/.test(readFileSync(path, 'utf8')), false, 'Source map named in ' + path)
  }
  const scripts = readdirSync(join(web, 'assets')).filter(name => name.endsWith('.js'))
  assert.ok(scripts.some(name => name.startsWith('index-')), 'The app is missing')
  for (const name of scripts) {
    const { mappings, sources } = JSON.parse(readFileSync(join(dist, 'maps', name + '.map'), 'utf8'))
    assert.ok(mappings && sources.length, 'Empty source map of ' + name)
  }
}
