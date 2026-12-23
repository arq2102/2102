// Загружает рисунки из images/ в Workers KV. Ключ — артикул: images/AVT-16.svg → AVT-16
//   npm run images            в Cloudflare
//   npm run images -- --local в локальное хранилище для npm run dev
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'

const NAMESPACE_ID = '6a0494a63c064a3c91cd4d3008c349f6'

const images = readdirSync('images')
  .filter((file) => file.endsWith('.svg'))
  .map((file) => ({ key: file.slice(0, -4), value: readFileSync(`images/${file}`, 'utf8') }))

const args = ['kv', 'keys', 'bulk-put', '--namespace-id', NAMESPACE_ID, '--body', JSON.stringify(images)]
const { status } = spawnSync(
  process.execPath,
  ['node_modules/cf/bin/cf', ...args, ...process.argv.slice(2)],
  { stdio: 'inherit' },
)
if (status !== 0) process.exit(status ?? 1)
console.log(`Загружено рисунков: ${images.length}`)
