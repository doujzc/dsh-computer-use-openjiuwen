import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const prepare = fileURLToPath(new URL('./prepare.py', import.meta.url))
const cache = process.env.DSH_COMPUTER_USE_ASSET_CACHE
const windows = process.platform === 'win32'
const args = [...(windows ? ['-3'] : []), prepare, ...(cache ? ['--asset-cache', cache] : [])]
const run = spawnSync(windows ? 'py' : 'python3', args, { stdio: 'inherit' })
if (run.error) throw run.error
process.exitCode = run.status ?? 1
