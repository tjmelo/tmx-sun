import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workflow = await readFile(new URL('../.github/workflows/tag-release.yml', import.meta.url), 'utf8')
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

function jobBlock(jobName) {
  const start = workflow.indexOf(`  ${jobName}:\n`)
  assert.notEqual(start, -1, `workflow is missing job "${jobName}"`)
  const followingJob = workflow.slice(start + 1).search(/\n  [a-z][\w-]*:\n/)
  return workflow.slice(start, followingJob === -1 ? undefined : start + 1 + followingJob)
}

test('only pushed v-tags start the release workflow; draft and branch events do not', () => {
  assert.match(workflow, /^on:\n  push:\n    tags:\n      - ['"]v\*['"]/m)
  assert.doesNotMatch(workflow, /^\s+workflow_run:|^\s+release:\s*$/m)
  assert.doesNotMatch(workflow, /^\s+branches:/m)
})

test('SemVer validation, immutable checkout, rerun identity, and release quality gates are explicit', () => {
  const validate = jobBlock('validate-tag')
  const semver = new RegExp(validate.match(/semver_regex='([^']+)'/)?.[1] ?? '(?!)')
  for (const tag of ['v0.0.0', 'v1.2.3', 'v2.0.0-rc.1', 'v1.2.3+build.5']) {
    assert.equal(semver.test(tag), true, `${tag} must be a supported release tag`)
  }
  for (const tag of ['1.2.3', 'v01.2.3', 'v1.2', 'v1.2.3-01']) {
    assert.equal(semver.test(tag), false, `${tag} must not be a supported release tag`)
  }
  assert.match(validate, /git rev-parse --verify "\$\{TAG_NAME\}\^\{commit\}"/)
  assert.match(validate, /EVENT_COMMIT_SHA: \$\{\{ github\.sha \}\}/)
  assert.match(validate, /commit_sha.*EVENT_COMMIT_SHA/s)
  assert.match(validate, /ref: \$\{\{ steps\.resolve\.outputs\.commit_sha \}\}/)
  assert.match(validate, /git rev-parse HEAD/)
  assert.match(validate, /yarn install --frozen-lockfile/)
  assert.match(validate, /yarn test:release/)
  assert.match(validate, /yarn lint/)
  assert.match(validate, /yarn build/)
  const deploy = jobBlock('deploy-release')
  assert.match(deploy, /git rev-parse --verify "\$\{TAG_NAME\}\^\{commit\}"/)
  assert.doesNotMatch(deploy, /git push|git tag (?:-f|--force)|force-push/i)
})

test('the validated tag and full SHA artifact precede deployment without draft dependency', () => {
  const validate = jobBlock('validate-tag')
  const draft = jobBlock('draft-release')
  const deploy = jobBlock('deploy-release')
  assert.match(validate, /git rev-parse --verify "\$\{TAG_NAME\}\^\{commit\}"/)
  assert.match(validate, /ref: \$\{\{ steps\.resolve\.outputs\.commit_sha \}\}/)
  assert.match(validate, /yarn install --frozen-lockfile/)
  assert.match(validate, /yarn test:release/)
  assert.match(validate, /yarn lint/)
  assert.match(validate, /yarn build/)
  assert.match(validate, /deployment-artifact\.mjs create/)
  assert.match(validate, /actions\/upload-artifact@v4/)
  assert.match(validate, /commit_sha: \$\{\{ steps\.resolve\.outputs\.commit_sha \}\}/)
  assert.match(validate, /RUN_ID: \$\{\{ github\.run_id \}\}/)

  assert.match(draft, /needs: validate-tag/)
  assert.match(draft, /draft: true/)
  assert.match(draft, /generate_release_notes: true/)
  assert.match(draft, /GET "\$release_by_tag_url"/)
  assert.match(draft, /Release already exists/)
  assert.match(draft, /for attempt in 1 2 3/)
  assert.match(draft, /Ambiguous release creation/)
  assert.match(draft, /no retry was attempted/)
  assert.match(draft, /\.draft == true/)
  assert.match(draft, /not production deployment approval/)
  assert.match(draft, /contains\(\$notice\)/)
  const successfulCreate = draft.indexOf('"201"')
  const bodyPatch = draft.indexOf('api_request PATCH "$api_root/releases/$release_id"')
  assert.ok(successfulCreate >= 0 && bodyPatch > successfulCreate)
  assert.match(deploy, /needs: validate-tag/)
  assert.doesNotMatch(deploy, /needs:.*draft-release/)
  assert.match(deploy, /environment:\s*production/)
  assert.match(deploy, /run-id: \$\{\{ github\.run_id \}\}/)
  assert.match(deploy, /deployment-artifact\.mjs verify/)
  assert.match(deploy, /PRODUCTION_DEPLOYMENT_ENABLED/)
})

test('gate evaluation and artifact verification precede two independent target attempts', () => {
  const deploy = jobBlock('deploy-release')
  const artifactVerify = deploy.indexOf('deployment-artifact.mjs verify')
  const gate = deploy.indexOf('check-remote-compatibility.mjs')
  const pages = deploy.indexOf('GitHub Pages deployment')
  const netlify = deploy.indexOf('Netlify production deployment')
  const summary = deploy.indexOf('deployment-results.mjs summary')
  assert.ok(artifactVerify >= 0 && gate > artifactVerify)
  assert.ok(pages > gate && netlify > pages)
  assert.ok(summary > netlify)
  assert.match(deploy, /if: always\(\)/)
  assert.match(deploy, /continue-on-error: true/)
  assert.match(deploy, /provider-acknowledgement-uncertain/)
  assert.match(deploy, /provider-timeout/)
  assert.match(deploy, /unauthorized\|forbidden/)
  assert.match(deploy, /GITHUB_PAGES_RESULT/)
  assert.match(deploy, /NETLIFY_RESULT/)
  assert.match(deploy, /NETLIFY_AUTH_TOKEN/)
  assert.match(deploy, /NETLIFY_SITE_ID/)
  assert.match(deploy, /netlify deploy --prod --dir dist/)
  assert.match(deploy, /GITHUB_PAGES_DEPLOY_ENABLED/)
  assert.match(deploy, /PRODUCTION_DEPLOYMENT_ENABLED/)
  assert.doesNotMatch(deploy, /--site\s+\$NETLIFY_SITE_ID/)
  assert.doesNotMatch(deploy, /--auth\s+\$NETLIFY_AUTH_TOKEN/)
})

test('permissions are least privilege and provider configuration is protected', () => {
  assert.match(workflow, /^permissions:\n  contents: read$/m)
  assert.match(jobBlock('draft-release'), /permissions:\n\s+contents: write/)
  assert.match(jobBlock('deploy-release'), /permissions:\n\s+actions: read\n\s+contents: write/)
  assert.match(jobBlock('deploy-release'), /environment:\s*production/)
  assert.match(jobBlock('deploy-release'), /secrets\.NETLIFY_AUTH_TOKEN/)
})

test('deployment contract has no tag mutation, package publish, remote deploy, or URL change', () => {
  const deploy = jobBlock('deploy-release')
  assert.doesNotMatch(deploy, /git push .*tags|git tag (?:-f|--force)|force-push/i)
  assert.doesNotMatch(deploy, /npm publish|yarn publish|npm pack/i)
  assert.doesNotMatch(deploy, /tmx-(?:mercury|moon|earth).*deploy|remote application deployment/i)
  assert.doesNotMatch(deploy, /sed .*VITE_REMOTE|VITE_REMOTE_.*>>?/)
  assert.match(deploy, /TAG_NAME: \$\{\{ github\.ref_name \}\}/)
  assert.match(deploy, /COMMIT_SHA: \$\{\{ needs\.validate-tag\.outputs\.commit_sha \}\}/)
})

test('release script remains the only version/tag producer and deploy uses guarded local wrapper', () => {
  assert.equal(packageJson.devDependencies['netlify-cli'], '27.23.1')
  assert.equal(packageJson.scripts.deploy, 'node scripts/deploy.mjs')
  assert.equal(packageJson.scripts.predeploy, 'yarn build')
  assert.match(packageJson.scripts['test:release'], /tests\/deployment-gate\.test\.mjs/)
  assert.equal(packageJson.scripts.release, 'node scripts/release.mjs')
  assert.doesNotMatch(packageJson.scripts.deploy, /--force|skip-gate|override/i)
})
