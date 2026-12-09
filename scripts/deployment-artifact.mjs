import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import remoteRegistry from '../config/active-remotes.json' with { type: 'json' }

const manifestName = 'deployment-artifact-manifest.json'

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function hashRemoteConfiguration(configuration = {}) {
  const ordered = Object.fromEntries(
    Object.entries(configuration).sort(([left], [right]) => left.localeCompare(right)),
  )
  return hash(Buffer.from(JSON.stringify(ordered)))
}

async function listFiles(directory, relative = '') {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.posix.join(relative.split(path.sep).join('/'), entry.name)
    const absolute = path.join(directory, child)
    const stat = await lstat(absolute)
    if (stat.isSymbolicLink()) throw new Error('Artifact contains a symbolic link')
    if (stat.isDirectory()) {
      files.push(...await listFiles(directory, child))
    } else if (stat.isFile() && child !== manifestName) {
      files.push({ path: child, sha256: hash(await readFile(absolute)) })
    } else if (!stat.isFile()) {
      throw new Error('Artifact contains an unsupported file type')
    }
  }
  return files
}

export async function createArtifactManifest({
  directory,
  tagName,
  commitSha,
  runId,
  remoteConfiguration = {},
}) {
  if (!tagName || !/^[0-9a-f]{40}$/i.test(commitSha ?? '') || !runId) {
    throw new Error('Artifact identity requires tag, full commit SHA, and workflow run ID')
  }
  const files = (await listFiles(directory)).sort((left, right) => left.path.localeCompare(right.path))
  if (files.length === 0) throw new Error('Artifact has no files')
  const manifest = {
    schemaVersion: 1,
    tagName,
    commitSha,
    runId: String(runId),
    remoteConfigurationSha256: hashRemoteConfiguration(remoteConfiguration),
    files,
  }
  await writeFile(path.join(directory, manifestName), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

export async function verifyArtifactManifest({
  directory,
  tagName,
  commitSha,
  runId,
  remoteConfiguration = {},
  manifest,
}) {
  const actualManifest = manifest
    ?? JSON.parse(await readFile(path.join(directory, manifestName), 'utf8'))
  if (actualManifest.schemaVersion !== 1) throw new Error('Unsupported artifact manifest schema')
  if (actualManifest.tagName !== tagName) throw new Error('Artifact tag does not match validated tag')
  if (actualManifest.commitSha !== commitSha) throw new Error('Artifact SHA does not match validated commit')
  if (String(actualManifest.runId) !== String(runId)) throw new Error('Artifact run ID does not match current workflow run')
  if (actualManifest.remoteConfigurationSha256 !== hashRemoteConfiguration(remoteConfiguration)) {
    throw new Error('Artifact remote configuration does not match validated build configuration')
  }
  const actualFiles = (await listFiles(directory)).sort((left, right) => left.path.localeCompare(right.path))
  if (JSON.stringify(actualFiles) !== JSON.stringify(actualManifest.files)) {
    throw new Error('Artifact file contents or integrity digest do not match manifest')
  }
  return true
}

function remoteConfigurationFromEnv(env) {
  return Object.fromEntries(
    remoteRegistry.remotes.map(({ productionUrlSource }) => [
      productionUrlSource,
      env[productionUrlSource] ?? '',
    ]),
  )
}

async function main() {
  const action = process.argv[2]
  const identity = {
    directory: process.env.ARTIFACT_DIRECTORY ?? 'dist',
    tagName: process.env.TAG_NAME,
    commitSha: process.env.COMMIT_SHA,
    runId: process.env.RUN_ID,
    remoteConfiguration: remoteConfigurationFromEnv(process.env),
  }
  if (action === 'create') {
    await createArtifactManifest(identity)
    process.stdout.write('Release artifact manifest created and bound to tag, SHA, run, and remote configuration.\n')
    return
  }
  if (action === 'verify') {
    await verifyArtifactManifest(identity)
    process.stdout.write('Release artifact manifest and file digests verified.\n')
    return
  }
  throw new Error('Expected artifact action: create or verify')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`Release artifact validation failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
