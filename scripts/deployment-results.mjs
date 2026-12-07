import { appendFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const states = new Set(['blocked', 'succeeded', 'failed', 'uncertain'])

function resultState(error) {
  return error?.uncertain === true || error?.code === 'ETIMEDOUT' || error?.code === 'TIMEOUT'
    ? 'uncertain'
    : 'failed'
}

export async function runTargetDeployments({ gate, githubPages, netlify }) {
  if (gate?.verdict !== 'open') return { githubPages: 'blocked', netlify: 'blocked' }
  const results = {}
  for (const [target, deploy] of [['githubPages', githubPages], ['netlify', netlify]]) {
    try {
      await deploy()
      results[target] = 'succeeded'
    } catch (error) {
      results[target] = resultState(error)
    }
  }
  return results
}

function safeText(value, secrets) {
  let text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ')
  for (const secret of secrets.filter((item) => typeof item === 'string' && item.length > 0)) {
    text = text.split(secret).join('[REDACTED]')
  }
  return text.replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]')
}

export function renderDeploymentSummary({ tagName, commitSha, gate, targets, secrets = [] }) {
  const safe = (value) => safeText(value, secrets)
  const pageState = states.has(targets?.githubPages) ? targets.githubPages : 'blocked'
  const netlifyState = states.has(targets?.netlify) ? targets.netlify : 'blocked'
  return [
    '## Release deployment status',
    '',
    `- Tag: \`${safe(tagName)}\``,
    `- Commit: \`${safe(commitSha)}\``,
    `- React singleton gate: **${safe(gate?.verdict === 'open' ? 'open' : 'blocked')}**`,
    `- Gate detail: ${safe(gate?.reason ?? 'Compatibility evidence unavailable or validation did not complete.')}`,
    `- GitHub Pages: **${pageState}**`,
    `- Netlify: **${netlifyState}**`,
    '',
    'A complete dual deployment is confirmed only when both targets report succeeded.',
    '',
  ].join('\n')
}

async function main() {
  if (process.argv[2] !== 'summary') throw new Error('Expected summary action')
  const summary = renderDeploymentSummary({
    tagName: process.env.TAG_NAME,
    commitSha: process.env.COMMIT_SHA,
    gate: { verdict: process.env.GATE_VERDICT, reason: process.env.GATE_REASON },
    targets: {
      githubPages: process.env.GITHUB_PAGES_RESULT,
      netlify: process.env.NETLIFY_RESULT,
    },
    secrets: [process.env.NETLIFY_AUTH_TOKEN],
  })
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary)
  else process.stdout.write(summary)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch(() => {
    process.stderr.write('Could not write release deployment summary.\n')
    process.exitCode = 1
  })
}
