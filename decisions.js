import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

const initial = { enabled: false, provider: 'chat', model: '', endpoint: '', apiKey: '' }

export function publicConfig({ apiKey, ...config }) {
  return { ...config, hasKey: Boolean(apiKey) }
}

export function loadConfig(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return { ...initial }; throw error }
}

export function saveConfig(file, input, previous) {
  if (!input || typeof input.enabled !== 'boolean' || !['chat', 'responses', 'decisions', 'systemone'].includes(input.provider)
      || typeof input.model !== 'string' || typeof input.endpoint !== 'string'
      || (input.apiKey !== undefined && typeof input.apiKey !== 'string')) throw new TypeError('Invalid Decisions settings')
  const endpoint = input.endpoint.trim(), model = input.model.trim()
  if (input.enabled && (!model || !endpoint)) throw new TypeError('Enter a model and endpoint')
  if (endpoint) {
    const url = new URL(endpoint)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new TypeError('Enter an HTTP(S) endpoint')
  }
  const apiKey = input.apiKey ?? (previous.endpoint === endpoint ? previous.apiKey : '')
  const next = { enabled: input.enabled, provider: input.provider, model, endpoint, apiKey }
  if (Object.keys(next).every(key => next[key] === previous[key])) return previous
  const temp = file + '.' + randomUUID()
  try {
    writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
  return next
}

export function decisionsEnvironment(parent, config) {
  const env = Object.fromEntries(Object.entries(parent).filter(([key]) => !key.toUpperCase().startsWith('COMPUTER_USE_DECISIONS_')))
  if (config?.enabled) Object.assign(env, {
    COMPUTER_USE_DECISIONS_PROVIDER: config.provider, COMPUTER_USE_DECISIONS_MODEL: config.model,
    COMPUTER_USE_DECISIONS_URL: config.endpoint, COMPUTER_USE_DECISIONS_API_KEY: config.apiKey,
  })
  return env
}
