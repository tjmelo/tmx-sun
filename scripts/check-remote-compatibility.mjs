import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import remoteRegistry from '../config/active-remotes.json' with { type: 'json' }
import packageJson from '../package.json' with { type: 'json' }

const MAX_AGE_MS = 24 * 60 * 60 * 1000
const schemaVersion = 1

function majorOf(version) {
  return typeof version === 'string' ? version.match(/^(?:\^|~)?(\d+)\./)?.[1] : undefined
}

function safeFailure(code, remote) {
  return { remote, code }
}

export function inspectRemoteInventory(registry, routeSource) {
  const errors = []
  const remotes = Array.isArray(registry?.remotes) ? registry.remotes : []
  const aliases = remotes.map((remote) => remote?.alias)
  const seenAliases = new Set()
  for (const remote of remotes) {
    if (!remote || typeof remote.alias !== 'string' || !remote.alias) {
      errors.push({ remote: 'registry', code: 'invalid-registry-entry' })
      continue
    }
    if (seenAliases.has(remote.alias)) errors.push(safeFailure('duplicate-alias', remote.alias))
    seenAliases.add(remote.alias)
    if (!remote.applicationId || !remote.productionUrlSource || !remote.route) {
      errors.push(safeFailure('incomplete-registry-entry', remote.alias))
    }
    if (
      typeof remote.entryPath !== 'string'
      || typeof remote.attestationPath !== 'string'
      || remote.attestationPath.startsWith('/')
      || remote.attestationPath.split('/').includes('..')
    ) {
      errors.push(safeFailure('invalid-evidence-path', remote.alias))
    }
    if (remote.active !== true && routeSource.includes(`'${remote.alias}/`)) {
      errors.push(safeFailure('inactive-remote-mounted', remote.alias))
    }
  }

  const importedAliases = new Set(
    [...routeSource.matchAll(/import\(\s*['"]([^/'"]+)\//g)].map((match) => match[1]),
  )
  const mountedRoutes = new Set(
    [...routeSource.matchAll(/<Route\b[^>]*\bpath=['"]([^'"]+)['"]/g)].map((match) => match[1]),
  )
  for (const alias of importedAliases) {
    if (!aliases.includes(alias)) errors.push(safeFailure('unregistered-import', alias))
  }
  for (const remote of remotes.filter((candidate) => candidate.active)) {
    if (!importedAliases.has(remote.alias)) errors.push(safeFailure('active-remote-not-imported', remote.alias))
    if (!mountedRoutes.has(remote.route)) errors.push(safeFailure('active-route-missing', remote.alias))
  }
  for (const remote of remotes.filter((candidate) => !candidate.active)) {
    if (importedAliases.has(remote.alias) || mountedRoutes.has(remote.route)) {
      errors.push(safeFailure('inactive-remote-mounted', remote.alias))
    }
  }
  if (remotes.length === 0) errors.push(safeFailure('empty-remote-registry', 'registry'))
  return { valid: errors.length === 0, errors }
}

function federationEntryUrl(remote, env) {
  const value = env[remote.productionUrlSource]
  if (typeof value !== 'string' || value.trim() === '') return { error: 'missing-production-url' }
  const separator = value.indexOf('@')
  if (separator <= 0 || value.slice(0, separator) !== remote.alias) {
    return { error: 'invalid-federation-url' }
  }
  try {
    const url = new URL(value.slice(separator + 1))
    if (url.protocol !== 'https:' || url.username || url.password) return { error: 'invalid-production-origin' }
    if (remote.entryPath && !url.pathname.endsWith(`/${remote.entryPath}`)) {
      return { error: 'unexpected-entry-path' }
    }
    return { url }
  } catch {
    return { error: 'invalid-production-url' }
  }
}

async function fetchSameOrigin(url, origin, fetchImpl) {
  let current = url
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await fetchImpl(current, {
      cache: 'no-store',
      redirect: 'manual',
      headers: { 'cache-control': 'no-cache, no-store', pragma: 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location || redirects === 3) throw new Error('redirect-rejected')
      const next = new URL(location, current)
      if (next.origin !== origin || next.protocol !== 'https:') throw new Error('off-origin-redirect')
      current = next
      continue
    }
    if (!response.ok) throw new Error('http-failure')
    return response
  }
  throw new Error('redirect-rejected')
}

function validateAttestation(attestation, remote, digest, now) {
  if (!attestation || typeof attestation !== 'object' || Array.isArray(attestation)) return 'malformed-attestation'
  const allowedRootKeys = new Set([
    'schemaVersion',
    'applicationId',
    'deploymentRevision',
    'issuedAt',
    'expiresAt',
    'remoteEntrySha256',
    'shared',
  ])
  if (Object.keys(attestation).some((key) => !allowedRootKeys.has(key))) return 'malformed-attestation'
  if (attestation.schemaVersion !== schemaVersion) return 'unsupported-schema'
  if (attestation.applicationId !== remote.applicationId) return 'identity-mismatch'
  if (typeof attestation.deploymentRevision !== 'string' || !/^[a-fA-F0-9]{7,64}$/.test(attestation.deploymentRevision)) {
    return 'missing-revision'
  }
  if (attestation.remoteEntrySha256 !== digest) return 'entry-digest-mismatch'
  const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/
  if (!utcTimestamp.test(attestation.issuedAt) || !utcTimestamp.test(attestation.expiresAt)) {
    return 'invalid-timestamp'
  }
  const issuedAt = Date.parse(attestation.issuedAt)
  const expiresAt = Date.parse(attestation.expiresAt)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return 'invalid-timestamp'
  if (issuedAt > now) return 'future-attestation'
  if (now - issuedAt > MAX_AGE_MS) return 'stale-attestation'
  if (expiresAt <= now || expiresAt <= issuedAt) return 'expired-attestation'
  const react = attestation.shared?.react
  const reactDom = attestation.shared?.reactDom
  if (
    !attestation.shared
    || Object.keys(attestation.shared).some((key) => !['react', 'reactDom'].includes(key))
    || [react, reactDom].some((dependency) => (
      !dependency
      || Object.keys(dependency).some((key) => !['version', 'singleton'].includes(key))
    ))
  ) return 'malformed-attestation'
  if (majorOf(react?.version) !== '19' || majorOf(reactDom?.version) !== '19') return 'react-version-mismatch'
  if (react?.singleton !== true || reactDom?.singleton !== true) return 'singleton-not-confirmed'
  return undefined
}

async function inspectRemote(remote, endpoint, fetchImpl, now) {
  if (majorOf(remote.documentedReactVersion) !== '19') {
    return { remote: remote.alias, state: 'blocked', code: 'documented-incompatible' }
  }
  if (endpoint.error) return { remote: remote.alias, state: 'blocked', code: endpoint.error }
  try {
    const entryResponse = await fetchSameOrigin(endpoint.url, endpoint.url.origin, fetchImpl)
    const entryBytes = Buffer.from(await entryResponse.arrayBuffer())
    const digest = createHash('sha256').update(entryBytes).digest('hex')
    const attestationUrl = new URL(remote.attestationPath, endpoint.url)
    const attestationResponse = await fetchSameOrigin(attestationUrl, endpoint.url.origin, fetchImpl)
    let attestation
    try {
      attestation = await attestationResponse.json()
    } catch {
      return { remote: remote.alias, state: 'blocked', code: 'malformed-attestation' }
    }
    const code = validateAttestation(attestation, remote, digest, now)
    return code
      ? { remote: remote.alias, state: 'blocked', code }
      : { remote: remote.alias, state: 'compatible', code: 'verified' }
  } catch (error) {
    const code = error?.message === 'off-origin-redirect'
      ? 'off-origin-redirect'
      : error?.message === 'redirect-rejected'
        ? 'redirect-rejected'
        : error?.message === 'http-failure'
          ? 'http-failure'
          : 'evidence-unavailable'
    return { remote: remote.alias, state: 'blocked', code }
  }
}

export async function evaluateCompatibility({
  registry = remoteRegistry,
  routeSource,
  env = process.env,
  hostVersions = { react: packageJson.dependencies.react, reactDom: packageJson.dependencies['react-dom'] },
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  let source = routeSource
  if (typeof source !== 'string') {
    source = await readFile(new URL('../src/Router.tsx', import.meta.url), 'utf8')
  }
  const inventory = inspectRemoteInventory(registry, source)
  const activeRemotes = Array.isArray(registry?.remotes)
    ? registry.remotes.filter((remote) => remote?.active === true)
    : []
  const hostCompatible = majorOf(hostVersions.react) === '19' && majorOf(hostVersions.reactDom) === '19'
  const inventoryRemotes = new Set(inventory.errors.map(({ remote }) => remote))
  const results = await Promise.all(activeRemotes.map(async (remote) => {
    if (!hostCompatible) return { remote: remote.alias, state: 'blocked', code: 'host-version-mismatch' }
    if (!inventory.valid && (inventoryRemotes.has(remote.alias) || inventoryRemotes.has('registry'))) {
      return { remote: remote.alias, state: 'blocked', code: 'inventory-invalid' }
    }
    return inspectRemote(remote, federationEntryUrl(remote, env), fetchImpl, now)
  }))
  const failed = results.filter(({ state }) => state !== 'compatible')
  const verdict = inventory.valid && hostCompatible && results.length > 0 && failed.length === 0
    ? 'open'
    : 'blocked'
  return {
    verdict,
    checkedAt: new Date(now).toISOString(),
    hostReactMajor: majorOf(hostVersions.react) ?? 'unknown',
    hostReactDomMajor: majorOf(hostVersions.reactDom) ?? 'unknown',
    blockedRemotes: failed.map(({ remote }) => remote),
    failures: [
      ...inventory.errors,
      ...(!hostCompatible ? [{ remote: 'host', code: 'host-version-mismatch' }] : []),
      ...failed.map(({ remote, code }) => ({ remote, code })),
    ],
    remoteResults: results,
  }
}

async function main() {
  dotenv.config({ path: '.env.production' })
  const result = await evaluateCompatibility()
  process.stdout.write(`${JSON.stringify(result)}\n`)
  if (result.verdict !== 'open') process.exitCode = 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch(() => {
    process.stdout.write(`${JSON.stringify({
      verdict: 'blocked',
      blockedRemotes: remoteRegistry.remotes.map(({ alias }) => alias),
      failures: [{ remote: 'gate', code: 'evaluation-failed' }],
    })}\n`)
    process.exitCode = 1
  })
}
