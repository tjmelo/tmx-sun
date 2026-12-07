import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { evaluateCompatibility } from './check-remote-compatibility.mjs'

export async function runDeploy({
  verifyCompatibility = evaluateCompatibility,
  spawn = spawnSync,
  output = console,
} = {}) {
  const gate = await verifyCompatibility()
  if (gate?.verdict !== 'open') {
    output.error(`Deployment blocked by React singleton gate: ${(gate?.blockedRemotes ?? []).join(', ') || 'evidence unavailable'}.`)
    return 1
  }
  const result = spawn('gh-pages', ['-d', 'dist'], { stdio: 'inherit' })
  if (result.error) {
    output.error('GitHub Pages deployment failed: provider command unavailable.')
    return 1
  }
  return result.status ?? 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runDeploy().then((status) => {
    process.exitCode = status
  }).catch(() => {
    console.error('Deployment blocked: compatibility gate could not be evaluated.')
    process.exitCode = 1
  })
}
