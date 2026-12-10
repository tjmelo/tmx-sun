import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmodSync, writeFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  evaluateCompatibility,
  inspectRemoteInventory,
} from '../scripts/check-remote-compatibility.mjs'
import {
  createArtifactManifest,
  verifyArtifactManifest,
} from '../scripts/deployment-artifact.mjs'
import {
  renderDeploymentSummary,
  runTargetDeployments,
} from '../scripts/deployment-results.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const registry = JSON.parse(
  await readFile(new URL('../config/active-remotes.json', import.meta.url), 'utf8'),
)
const tagWorkflow = await readFile(new URL('../.github/workflows/tag-release.yml', import.meta.url), 'utf8')
const actualRouterSource = await readFile(new URL('../src/Router.tsx', import.meta.url), 'utf8')
const viteConfigSource = await readFile(new URL('../vite.config.ts', import.meta.url), 'utf8')
const verifiedRegistry = {
  ...registry,
  remotes: registry.remotes.map((remote) => ({ ...remote, documentedReactVersion: '19.3.1' })),
}
const entryBytes = await readFile(new URL('./fixtures/deployment/remote-entry.js', import.meta.url))
const entryDigest = createHash('sha256').update(entryBytes).digest('hex')
const fixedNow = Date.parse('2026-12-07T12:00:00.000Z')
const attestationTemplate = JSON.parse(
  await readFile(new URL('./fixtures/deployment/attestation-template.json', import.meta.url), 'utf8'),
)

function routeSource(remotes = verifiedRegistry.remotes) {
  return remotes
    .map(({ alias, route }) => `import('${alias}/${alias}') <Route path="${route}" />`)
    .join('\n')
}

function createResponses(remotes = verifiedRegistry.remotes, overrides = {}) {
  const responses = new Map()
  for (const remote of remotes) {
    const url = `https://remote-${remote.applicationId}.example.test/${remote.applicationId}`
    const endpoint = `${remote.alias}@${url}/remoteEntry.js`
    const attestation = {
      ...structuredClone(attestationTemplate),
      applicationId: remote.applicationId,
      remoteEntrySha256: entryDigest,
      ...overrides[remote.alias],
    }
    responses.set(`${url}/remoteEntry.js`, new Response(entryBytes, { status: 200 }))
    responses.set(
      `${url}/.well-known/tmx-react-singleton.json`,
      new Response(JSON.stringify(attestation), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    remote.testEndpoint = endpoint
  }
  return responses
}

function environmentFor(remotes = verifiedRegistry.remotes) {
  return Object.fromEntries(
    remotes.map((remote) => [remote.productionUrlSource, remote.testEndpoint]),
  )
}

function mockFetch(responses, calls = []) {
  return async (url, options) => {
    calls.push({ url: String(url), options })
    const response = responses.get(String(url))
    if (!response) throw new Error('fixture response missing')
    return response
  }
}

test('documented Moon and Earth React 18.3.1 state keeps production gate closed', async () => {
  const moon = registry.remotes.find(({ alias }) => alias === 'TmxMoon')
  const earth = registry.remotes.find(({ alias }) => alias === 'TmxEarth')
  assert.equal(moon.documentedReactVersion, '18.3.1')
  assert.equal(earth.documentedReactVersion, '18.3.1')

  const result = await evaluateCompatibility({
    registry,
    routeSource: routeSource(),
    env: {},
    hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
    fetchImpl: async () => {
      throw new Error('missing endpoint must fail before network access')
    },
    now: fixedNow,
  })
  assert.equal(result.verdict, 'blocked')
  assert.deepEqual(new Set(result.blockedRemotes), new Set(['TmxMercury', 'TmxMoon', 'TmxEarth']))

  const liveEvidence = createResponses(registry.remotes)
  const contradiction = await evaluateCompatibility({
    registry,
    routeSource: routeSource(),
    env: environmentFor(registry.remotes),
    hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
    fetchImpl: mockFetch(liveEvidence),
    now: fixedNow,
  })
  assert.equal(contradiction.verdict, 'blocked')
  assert.ok(contradiction.failures.some(({ remote, code }) => remote === 'TmxMoon' && code === 'documented-incompatible'))
  assert.ok(contradiction.failures.some(({ remote, code }) => remote === 'TmxEarth' && code === 'documented-incompatible'))
})

test('missing or ambiguous configured remote inputs block the live gate before network access', async (t) => {
  const cases = [
    ['missing all remote inputs', {}],
    ['empty Moon input', { ...environmentFor(), VITE_REMOTE_TMX_MOON_PATH: '' }],
    ['ambiguous Moon input', { ...environmentFor(), VITE_REMOTE_TMX_MOON_PATH: 'Other@https://moon.example/remoteEntry.js' }],
  ]

  for (const [label, env] of cases) {
    await t.test(label, async () => {
      let fetchCalls = 0
      const result = await evaluateCompatibility({
        registry: verifiedRegistry,
        routeSource: routeSource(),
        env,
        hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
        fetchImpl: async () => {
          fetchCalls += 1
          throw new Error('invalid configuration must fail before network access')
        },
        now: fixedNow,
      })

      assert.equal(result.verdict, 'blocked')
      assert.equal(fetchCalls, 0)
      assert.ok(result.failures.some(({ code }) => (
        code === 'missing-production-url' || code === 'invalid-federation-url'
      )))
    })
  }
})

test('tagged gate and Docker build share exactly the active configured remote inputs', () => {
  const start = tagWorkflow.indexOf('  publish-docker-hub:\n')
  assert.notEqual(start, -1)
  const nextJob = tagWorkflow.slice(start + 1).search(/\n  [a-z][\w-]*:\n/)
  const publish = tagWorkflow.slice(start, nextJob === -1 ? undefined : start + 1 + nextJob)
  const activeInputs = registry.remotes
    .filter(({ active }) => active)
    .map(({ productionUrlSource }) => productionUrlSource)
    .sort()
  assert.deepEqual(activeInputs, [
    'VITE_REMOTE_TMX_EARTH_PATH',
    'VITE_REMOTE_TMX_MERCURY_PATH',
    'VITE_REMOTE_TMX_MOON_PATH',
  ])
  for (const input of activeInputs) {
    assert.match(publish, new RegExp(`${input}: \\$\\{\\{ vars\\.${input} \\}\\}`))
    assert.match(publish, new RegExp(`--build-arg "${input}=\\$\\{${input}\\}"`))
  }
  assert.ok(publish.indexOf('check-remote-compatibility.mjs') < publish.indexOf('docker build'))
})

test('every active remote must return fresh evidence for its exact live entry', async () => {
  const responses = createResponses()
  const calls = []
  const result = await evaluateCompatibility({
    registry: verifiedRegistry,
    routeSource: routeSource(),
    env: environmentFor(),
    hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
    fetchImpl: mockFetch(responses, calls),
    now: fixedNow,
  })

  assert.equal(result.verdict, 'open')
  assert.equal(result.remoteResults.length, verifiedRegistry.remotes.length)
  assert.equal(calls.length, verifiedRegistry.remotes.length * 2)
  assert.ok(calls.every(({ options }) => options.cache === 'no-store'))
  assert.ok(calls.every(({ options }) => options.redirect === 'manual'))
})

test('React, React DOM, freshness, identity, digest, and singleton mismatches fail closed', async (t) => {
  const cases = [
    ['React 18', { shared: { react: { version: '18.3.1', singleton: true }, reactDom: { version: '19.3.1', singleton: true } } }],
    ['React DOM 18', { shared: { react: { version: '19.3.1', singleton: true }, reactDom: { version: '18.3.1', singleton: true } } }],
    ['singleton disabled', { shared: { react: { version: '19.3.1', singleton: false }, reactDom: { version: '19.3.1', singleton: true } } }],
    ['React DOM singleton disabled', { shared: { react: { version: '19.3.1', singleton: true }, reactDom: { version: '19.3.1', singleton: false } } }],
    ['singleton missing', { shared: { react: { version: '19.3.1' }, reactDom: { version: '19.3.1', singleton: true } } }],
    ['wrong identity', { applicationId: 'other-application' }],
    ['mutable revision label', { deploymentRevision: 'main' }],
    ['entry digest mismatch', { remoteEntrySha256: '0'.repeat(64) }],
    ['stale evidence', { issuedAt: new Date(fixedNow - 25 * 60 * 60_000).toISOString() }],
    ['future evidence', { issuedAt: new Date(fixedNow + 60_000).toISOString() }],
    ['expired evidence', { expiresAt: new Date(fixedNow - 1).toISOString() }],
    ['unsupported schema', { schemaVersion: 99 }],
    ['unknown field', { adminOverride: true }],
  ]

  for (const [label, override] of cases) {
    await t.test(label, async () => {
      const responses = createResponses(verifiedRegistry.remotes, { TmxMoon: override })
      const result = await evaluateCompatibility({
        registry: verifiedRegistry,
        routeSource: routeSource(),
        env: environmentFor(),
        hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
        fetchImpl: mockFetch(responses),
        now: fixedNow,
      })

      assert.equal(result.verdict, 'blocked')
      assert.ok(result.blockedRemotes.includes('TmxMoon'))
    })
  }
})

test('host React and React DOM must both remain on major 19', async () => {
  const result = await evaluateCompatibility({
    registry: verifiedRegistry,
    routeSource: routeSource(),
    env: environmentFor(),
    hostVersions: { react: '19.3.1', reactDom: '18.3.1' },
    fetchImpl: async () => {
      throw new Error('incompatible host must fail before network access')
    },
    now: fixedNow,
  })
  assert.equal(result.verdict, 'blocked')
  assert.ok(result.failures.some(({ remote, code }) => remote === 'host' && code === 'host-version-mismatch'))
})

test('missing endpoints, malformed responses, HTTP errors, and off-origin redirects block the gate', async (t) => {
  await t.test('missing configured endpoint', async () => {
    const result = await evaluateCompatibility({
      registry: verifiedRegistry,
      routeSource: routeSource(),
      env: {},
      hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
      now: fixedNow,
    })
    assert.equal(result.verdict, 'blocked')
  })

  for (const [label, responseFor] of [
    ['HTTP error', () => new Response('', { status: 503 })],
    ['malformed JSON', () => new Response('{bad', { status: 200 })],
    ['off-origin redirect', () => new Response(null, { status: 302, headers: { location: 'https://attacker.example.test/entry' } })],
  ]) {
    await t.test(label, async () => {
      const responses = createResponses()
      responses.set(
        'https://remote-tmx-moon.example.test/tmx-moon/.well-known/tmx-react-singleton.json',
        responseFor(),
      )
      const result = await evaluateCompatibility({
        registry: verifiedRegistry,
        routeSource: routeSource(),
        env: environmentFor(),
        hostVersions: { react: '19.3.1', reactDom: '19.3.1' },
        fetchImpl: mockFetch(responses),
        now: fixedNow,
      })
      assert.equal(result.verdict, 'blocked')
    })
  }
})

test('registry and host route/import inventory must agree', () => {
  assert.equal(inspectRemoteInventory(registry, actualRouterSource).valid, true)
  assert.match(viteConfigSource, /active-remotes\.json/)
  assert.match(viteConfigSource, /remote\.productionUrlSource/)
  assert.equal(inspectRemoteInventory(verifiedRegistry, routeSource()).valid, true)
  const addedRemote = {
    alias: 'TmxMars',
    applicationId: 'tmx-mars',
    active: true,
    productionUrlSource: 'VITE_REMOTE_TMX_MARS_PATH',
    entryPath: 'remoteEntry.js',
    attestationPath: '.well-known/tmx-react-singleton.json',
    route: '/tmx-mars',
    documentedReactVersion: '19.0.0',
  }
  assert.equal(inspectRemoteInventory({ remotes: [...verifiedRegistry.remotes, addedRemote] }, routeSource()).valid, false)
  assert.equal(inspectRemoteInventory(verifiedRegistry, routeSource().replace('/tmx-moon', '/missing')).valid, false)
  const inactiveRegistry = {
    remotes: verifiedRegistry.remotes.map((remote) => (
      remote.alias === 'TmxMoon' ? { ...remote, active: false } : remote
    )),
  }
  assert.equal(inspectRemoteInventory(inactiveRegistry, routeSource()).valid, false)
  const unknownImport = `${routeSource()}\nimport('TmxUnknown/TmxUnknown')`
  assert.equal(inspectRemoteInventory(verifiedRegistry, unknownImport).valid, false)
  assert.equal(
    inspectRemoteInventory({ remotes: [...verifiedRegistry.remotes, verifiedRegistry.remotes[0]] }, routeSource()).valid,
    false,
  )
})

test('artifact manifest binds tag, commit, run, configuration, and every dist file', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tmx-release-artifact-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const dist = path.join(directory, 'dist')
  await mkdir(path.join(dist, 'assets'), { recursive: true })
  await writeFile(path.join(dist, 'index.html'), '<main>release</main>')
  await writeFile(path.join(dist, 'assets', 'host.js'), 'export default 19')
  const inputs = {
    directory: dist,
    tagName: 'v1.2.3',
    commitSha: 'b'.repeat(40),
    runId: '123456',
    remoteConfiguration: { VITE_REMOTE_TMX_MOON_PATH: 'TmxMoon@https://moon.example/remoteEntry.js' },
  }
  const manifest = await createArtifactManifest(inputs)
  assert.equal(
    await verifyArtifactManifest({ ...inputs, manifest }),
    true,
  )
  await assert.rejects(
    verifyArtifactManifest({
      ...inputs,
      remoteConfiguration: { VITE_REMOTE_TMX_MOON_PATH: 'TmxMoon@https://other.example/remoteEntry.js' },
      manifest,
    }),
    /configuration/i,
  )

  await writeFile(path.join(dist, 'assets', 'host.js'), 'tampered')
  await assert.rejects(verifyArtifactManifest({ ...inputs, manifest }), /integrity|digest|contents/i)
  await assert.rejects(
    verifyArtifactManifest({ ...inputs, tagName: 'v9.9.9', manifest }),
    /tag/i,
  )
  await assert.rejects(
    verifyArtifactManifest({ ...inputs, runId: '654321', manifest }),
    /run ID/i,
  )

  const cliDist = path.join(directory, 'cli-dist')
  await mkdir(cliDist)
  await writeFile(path.join(cliDist, 'index.html'), '<main>cli artifact</main>')
  const cliEnv = {
    ...process.env,
    ARTIFACT_DIRECTORY: cliDist,
    TAG_NAME: 'v1.2.3',
    COMMIT_SHA: 'b'.repeat(40),
    RUN_ID: '123456',
  }
  const create = spawnSync('node', ['scripts/deployment-artifact.mjs', 'create'], {
    cwd: root,
    env: cliEnv,
    encoding: 'utf8',
  })
  assert.equal(create.status, 0, create.stderr)
  const verify = spawnSync('node', ['scripts/deployment-artifact.mjs', 'verify'], {
    cwd: root,
    env: cliEnv,
    encoding: 'utf8',
  })
  assert.equal(verify.status, 0, verify.stderr)
})

test('target attempts are independent, report uncertain outcomes, and a closed gate blocks both', async () => {
  let pagesCalls = 0
  let netlifyCalls = 0
  const blocked = await runTargetDeployments({
    gate: { verdict: 'blocked', blockedRemotes: ['TmxMoon'] },
    githubPages: async () => { pagesCalls += 1 },
    netlify: async () => { netlifyCalls += 1 },
  })
  assert.deepEqual(blocked, { githubPages: 'blocked', netlify: 'blocked' })
  assert.equal(pagesCalls, 0)
  assert.equal(netlifyCalls, 0)

  const open = await runTargetDeployments({
    gate: { verdict: 'open', blockedRemotes: [] },
    githubPages: async () => { throw new Error('provider output may contain secrets') },
    netlify: async () => 'published',
  })
  assert.deepEqual(open, { githubPages: 'failed', netlify: 'succeeded' })

  const uncertain = await runTargetDeployments({
    gate: { verdict: 'open', blockedRemotes: [] },
    githubPages: async () => {
      const error = new Error('timeout')
      error.code = 'ETIMEDOUT'
      throw error
    },
    netlify: async () => {},
  })
  assert.deepEqual(uncertain, { githubPages: 'uncertain', netlify: 'succeeded' })
  const ambiguous = await runTargetDeployments({
    gate: { verdict: 'open', blockedRemotes: [] },
    githubPages: async () => {
      const error = new Error('acknowledgement lost')
      error.uncertain = true
      throw error
    },
    netlify: async () => {},
  })
  assert.deepEqual(ambiguous, { githubPages: 'uncertain', netlify: 'succeeded' })

  const success = await runTargetDeployments({
    gate: { verdict: 'open', blockedRemotes: [] },
    githubPages: async () => {},
    netlify: async () => {},
  })
  assert.deepEqual(success, { githubPages: 'succeeded', netlify: 'succeeded' })
})

test('summaries redact credentials and never imply dual success after partial deployment', () => {
  const secret = 'netlify-token-secret'
  const summary = renderDeploymentSummary({
    tagName: 'v1.2.3',
    commitSha: 'c'.repeat(40),
    gate: { verdict: 'open', reason: 'all remotes passed' },
    targets: { githubPages: 'failed', netlify: 'succeeded' },
    secrets: [secret],
  })
  assert.match(summary, /GitHub Pages: \*\*failed\*\*/)
  assert.match(summary, /Netlify: \*\*succeeded\*\*/)
  assert.doesNotMatch(summary, /dual deployment succeeded/i)
  assert.doesNotMatch(summary, new RegExp(secret))
})

test('direct yarn deploy stops at the closed gate before spawning gh-pages', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tmx-guarded-deploy-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const packageJsonSource = await readFile(new URL('../package.json', import.meta.url), 'utf8')
  await writeFile(path.join(directory, 'package.json'), packageJsonSource)
  await mkdir(path.join(directory, 'scripts'))
  await mkdir(path.join(directory, 'config'))
  await mkdir(path.join(directory, 'src'))
  await mkdir(path.join(directory, 'node_modules', '.bin'), { recursive: true })
  await symlink(path.join(root, 'node_modules', 'dotenv'), path.join(directory, 'node_modules', 'dotenv'))
  await Promise.all([
    'deploy.mjs',
    'check-remote-compatibility.mjs',
  ].map((file) => readFile(new URL(`../scripts/${file}`, import.meta.url))
    .then((contents) => writeFile(path.join(directory, 'scripts', file), contents))))
  await Promise.all([
    readFile(new URL('../config/active-remotes.json', import.meta.url))
      .then((contents) => writeFile(path.join(directory, 'config', 'active-remotes.json'), contents)),
    readFile(new URL('../src/Router.tsx', import.meta.url))
      .then((contents) => writeFile(path.join(directory, 'src', 'Router.tsx'), contents)),
  ])

  const marker = path.join(directory, 'gh-pages-was-spawned')
  const fakeBin = path.join(directory, 'node_modules', '.bin')
  for (const [command, contents] of [
    ['gh-pages', `#!/bin/sh\nprintf spawned > "${marker}"\n`],
    ['tsc', '#!/bin/sh\nexit 0\n'],
    ['vite', '#!/bin/sh\nexit 0\n'],
  ]) {
    const commandPath = path.join(fakeBin, command)
    writeFileSync(commandPath, contents)
    chmodSync(commandPath, 0o755)
  }
  const result = spawnSync('yarn', ['deploy'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
      VITE_REMOTE_TMX_MERCURY_PATH: '',
      VITE_REMOTE_TMX_MOON_PATH: '',
      VITE_REMOTE_TMX_EARTH_PATH: '',
    },
  })
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /gh-pages.*completed/i)
  assert.equal(spawnSync('test', ['-e', marker]).status, 1)
})
