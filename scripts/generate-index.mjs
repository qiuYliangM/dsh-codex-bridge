import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const root = resolve(import.meta.dirname, '..')
const commit = process.argv[2]
if (!/^[a-f0-9]{40}$/.test(commit || '')) throw new Error('Usage: node scripts/generate-index.mjs <audited 40-character commit>')
const pkg = JSON.parse(readFileSync(join(root, 'package.json')))
const destination = join(root, 'market/index.json')
const index = JSON.parse(readFileSync(destination, 'utf8'))
const plugin = index.plugins.find(item => item.name === pkg.name)
const url = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const locales = ['en', 'zh'].map(lang => [lang, JSON.parse(readFileSync(join(root, 'locale', lang + '.json'))).meta])
index.title = Object.fromEntries(locales.map(([lang, meta]) => [lang, meta.title]))
plugin.title = 'PeerBridge — DeepSeek & Codex'
plugin.description = Object.fromEntries(locales.map(([lang, meta]) => [lang, meta.description]))
const previous = plugin.versions.find(item => item.version === pkg.version)
if (previous && previous.source.commit !== commit) throw new Error('Cannot repoint a published version')
if (!previous) plugin.versions.unshift({
  version: pkg.version, publishTimestamp: Math.floor(Date.now() / 1000),
  source: { type: 'git', url, commit }, engines: { dsh: pkg.engines.dsh },
})
writeFileSync(destination, JSON.stringify(index, null, 2) + '\n')
console.log(`Index pins ${pkg.name}@${pkg.version} to ${commit}`)
