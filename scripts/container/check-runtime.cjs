// Run inside the final stage to exercise its actual libraries and unprivileged user.
const assert = require('node:assert/strict')
const { closeSync, existsSync, openSync } = require('node:fs')
const { spawnSync } = require('node:child_process')

assert.equal(process.getuid(), 1000)
assert.equal(process.getgid(), 1000)
for (const path of ['/bin/sh', '/usr/bin/apt', '/usr/local/bin/npm', '/usr/local/lib/node_modules/npm', '/usr/local/bin/yarn']) {
  assert.equal(existsSync(path), false, 'Unexpected runtime file ' + path)
}
// .trivyignore.yaml accepts a glibc fault that needs a locale. Without these the C library only has its built-in ones.
for (const path of ['/usr/lib/locale', '/usr/share/i18n', '/usr/share/locale']) {
  assert.equal(existsSync(path), false, 'Unexpected locale data ' + path)
}
for (const name of Object.keys(process.env)) {
  assert.equal(/^(LANG|LANGUAGE|LOCPATH|LC_.*)$/.test(name), false, 'Unexpected locale setting ' + name)
}
require('./check-maps.cjs')('dist')
require('sharp')
new (require('node:sqlite').DatabaseSync)(':memory:').close()

// backup.ts passes a directory descriptor to a short-lived child. Its lock
// must survive child exit and release when the parent closes the descriptor.
function lock(fd) {
  const result = spawnSync('flock', ['-n', '3'], {
    stdio: ['ignore', 'ignore', 'ignore', fd],
    timeout: 5000,
  })
  if (result.error) throw result.error
  return result.status
}
const first = openSync('/data', 'r')
const second = openSync('/data', 'r')
assert.equal(lock(first), 0)
assert.equal(lock(second), 1)
closeSync(first)
assert.equal(lock(second), 0)
closeSync(second)
