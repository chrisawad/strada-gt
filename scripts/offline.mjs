import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'

// Hash the actual release (including lazy network/renderer chunks, textures,
// fonts and app icons). No runtime dependency on a CDN or a cache manifest.
const root = 'dist'
const notices = join(root, 'third-party-notices.txt')
let credits = await readFile(notices, 'utf8')
for (const pkg of [
  '@fontsource-variable/inter',
  '@fontsource-variable/saira',
  '@fontsource/barlow-condensed',
]) {
  if (!credits.includes('## ' + pkg + ' - ')) {
    credits +=
      '\n\n## ' + pkg + ' - bundled font\n\n' + (await readFile(join('node_modules', pkg, 'LICENSE'), 'utf8'))
  }
}
await writeFile(notices, credits)
const paths = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile() && !['sw.js', '.nojekyll'].includes(f.name))
  .map((f) => relative(root, join(f.parentPath, f.name)).split(sep).join('/'))
  .sort()
const source = await readFile('scripts/worker.js', 'utf8')
const hash = createHash('sha256').update(source)
let size = 0
for (const file of paths) {
  const data = await readFile(join(root, file))
  hash.update(file).update(data)
  size += data.length
}
const tag = hash.digest('hex').slice(0, 16)
const release = source.replace('__VERSION__', tag).replace(/\/\*__FILES__\*\/\s*\[\]/, JSON.stringify(paths))
if (!release.includes(JSON.stringify(paths)) || !release.includes(tag))
  throw Error('Unexpanded offline worker placeholders')
await writeFile('dist/sw.js', release)
await writeFile('dist/.nojekyll', '')
console.log('Offline build', tag, paths.length, 'files', (size / 1048576).toFixed(2), 'MiB')
