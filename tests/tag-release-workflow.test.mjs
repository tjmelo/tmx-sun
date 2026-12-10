import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workflow = await readFile(new URL('../.github/workflows/tag-release.yml', import.meta.url), 'utf8')
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const releaseSource = await readFile(new URL('../scripts/release.mjs', import.meta.url), 'utf8')
const dockerignore = await readFile(new URL('../.dockerignore', import.meta.url), 'utf8')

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

test('Docker publication is an independent sibling of deployment after validated tag checks', () => {
  const publish = jobBlock('publish-docker-hub')
  const deploy = jobBlock('deploy-release')
  assert.match(publish, /needs:\s*validate-tag/)
  assert.doesNotMatch(publish, /needs:.*(?:draft-release|deploy-release)/)
  assert.match(deploy, /needs: validate-tag/)
  assert.doesNotMatch(deploy, /needs:.*publish-docker-hub/)
  assert.match(publish, /docker\.io\/\$\{DOCKER_USERNAME\}\/tmx-sun/)
  assert.match(publish, /TAG_NAME/)
  assert.match(publish, /COMMIT_SHA/)
  assert.match(publish, /publication only|image publication/i)
})

test('Docker publication accepts only stable release tags and revalidates exact commit identity', () => {
  const publish = jobBlock('publish-docker-hub')
  const stablePattern = publish.match(/stable_tag_regex='([^']+)'/)?.[1]
  assert.ok(stablePattern, 'publication must define a separate stable-tag regex')
  const stableTagRegex = new RegExp(stablePattern)
  for (const tag of ['v0.0.0', 'v1.2.3', 'v12.34.56']) {
    assert.equal(stableTagRegex.test(tag), true, `${tag} must be publishable`)
  }
  for (const tag of ['v1.2.3-rc.1', 'v1.2.3+build.5', 'v01.2.3', '1.2.3']) {
    assert.equal(stableTagRegex.test(tag), false, `${tag} must not be published`)
  }
  assert.match(publish, /ref: \$\{\{ needs\.validate-tag\.outputs\.commit_sha \}\}/)
  assert.match(publish, /"\$\{TAG_NAME\}\^\{commit\}"/)
  assert.match(publish, /EVENT_COMMIT_SHA/)
  assert.match(publish, /COMMIT_SHA/)
  assert.match(publish, /tag_commit.*COMMIT_SHA/s)
  assert.match(publish, /git rev-parse HEAD/)
})

test('Docker publication retains read-only permissions and does not invoke hosting or package publication', () => {
  const publish = jobBlock('publish-docker-hub')
  assert.match(workflow, /^permissions:\n  contents: read$/m)
  assert.doesNotMatch(publish, /^\s+permissions:/m)
  assert.doesNotMatch(publish, /contents:\s*write|packages:\s*write|deployments:\s*write/i)
  assert.doesNotMatch(publish, /npm publish|yarn publish|npm pack/i)
  assert.doesNotMatch(publish, /gh-pages|netlify deploy|PRODUCTION_DEPLOYMENT_ENABLED|GITHUB_PAGES/)
  assert.doesNotMatch(publish, /git push|git tag (?:-f|--force)|force-push/i)
})

test('gate and Docker build receive the same three configured remote inputs', () => {
  const publish = jobBlock('publish-docker-hub')
  const gate = publish.slice(publish.indexOf('check-remote-compatibility.mjs'))
  const build = publish.slice(publish.indexOf('docker build'))
  const remoteNames = [
    'VITE_REMOTE_TMX_MERCURY_PATH',
    'VITE_REMOTE_TMX_MOON_PATH',
    'VITE_REMOTE_TMX_EARTH_PATH',
  ]
  for (const name of remoteNames) {
    assert.match(publish, new RegExp(`${name}: \\$\\{\\{ vars\\.${name} \\}\\}`))
    assert.match(gate, new RegExp(name))
    assert.match(build, new RegExp(`--build-arg "${name}=`))
  }
  assert.equal((build.match(/--build-arg/g) ?? []).length, 3)
  assert.match(publish, /missing.*remote|remote.*missing/i)
  assert.match(publish, /git archive --format=tar "\$COMMIT_SHA"/)
  assert.match(publish, /rm -- "\$build_context\/\.env\.production"/)
  assert.match(build, /--file "\$build_context\/Dockerfile"/)
  assert.match(build, /"\$build_context" > "\$RUNNER_TEMP\/docker-build\.log"/)
  assert.ok(publish.indexOf('id: remote_config') < publish.indexOf('check-remote-compatibility.mjs'))
  assert.ok(publish.indexOf('check-remote-compatibility.mjs') < publish.indexOf('docker build'))
  assert.match(publish, /DOCKER_HUB_VERSION_TAGS_IMMUTABLE: \$\{\{ vars\.DOCKER_HUB_VERSION_TAGS_IMMUTABLE \}\}/)
  assert.match(publish, /DOCKER_HUB_VERSION_TAGS_IMMUTABLE.*true/)
  assert.match(dockerignore, /^\.env\*$/m)
  assert.match(dockerignore, /^!\.env\.production$/m)
})

test('gate must return fresh affirmative open evidence before any Docker operation', () => {
  const publish = jobBlock('publish-docker-hub')
  const gateIndex = publish.indexOf('check-remote-compatibility.mjs')
  const loginIndex = publish.indexOf('docker login')
  const buildIndex = publish.indexOf('docker build')
  const pushIndex = publish.indexOf('docker push')
  assert.ok(gateIndex >= 0 && loginIndex > gateIndex && buildIndex > loginIndex && pushIndex > buildIndex)
  assert.match(publish, /gate_exit/)
  assert.match(publish, /verdict.*open|open.*verdict/i)
  assert.match(publish, /continue-on-error:\s*true/)
  assert.match(publish, /if:.*steps\.gate\.outputs\.verdict == 'open'/)
  assert.match(publish, /steps\.credentials\.outputs\.state == 'available'/)
  assert.match(publish, /steps\.auth\.outputs\.state == 'authenticated'/)
  assert.match(publish, /steps\.preflight\.outputs\.state == 'absent'/)
  assert.match(publish, /blocked|skipped/i)
  assert.doesNotMatch(publish.slice(0, gateIndex), /secrets\.DOCKER_(?:USERNAME|PASSWORD)/)
  assert.doesNotMatch(publish.slice(0, gateIndex), /docker login|docker build|docker push/)
})

test('Docker credentials are secret-only, used through stdin, and never reach build arguments or summaries', () => {
  const publish = jobBlock('publish-docker-hub')
  const login = publish.indexOf('docker login')
  const gate = publish.indexOf('check-remote-compatibility.mjs')
  assert.ok(login > gate)
  assert.match(publish, /DOCKER_USERNAME: \$\{\{ secrets\.DOCKER_USERNAME \}\}/)
  assert.match(publish, /DOCKER_PASSWORD: \$\{\{ secrets\.DOCKER_PASSWORD \}\}/)
  assert.match(publish, /--password-stdin/)
  assert.doesNotMatch(publish, /--build-arg\s+(?:DOCKER_|.*PASSWORD)/)
  assert.match(publish, /set \+x/)
  assert.match(publish, /GITHUB_STEP_SUMMARY/)
  assert.doesNotMatch(publish, /(?:echo|printf).*DOCKER_(?:USERNAME|PASSWORD).*GITHUB_STEP_SUMMARY|GITHUB_STEP_SUMMARY.*DOCKER_(?:USERNAME|PASSWORD)/)
})

test('one Dockerfile build prepares both required image tags and reports verified digest success', () => {
  const publish = jobBlock('publish-docker-hub')
  assert.equal((publish.match(/docker build /g) ?? []).length, 1)
  assert.match(publish, /--file "\$build_context\/Dockerfile"/)
  assert.match(publish, /tmx-sun:\$\{TAG_NAME\}/)
  assert.match(publish, /:latest/)
  assert.match(publish, /org\.opencontainers\.image\.revision=\$\{COMMIT_SHA\}/)
  assert.match(publish, /remote-config-sha256=\$\{remote_config_digest\}/)
  assert.match(publish, /docker push "\$version_ref"/)
  assert.match(publish, /docker push "\$latest_ref"/)
  assert.match(publish, /digest/)
  assert.match(publish, /verified-success|verified success/i)
  assert.match(publish, /Image tags:.*latest/)
})

test('existing version tags fail closed and registry stages have distinct safe outcomes', () => {
  const publish = jobBlock('publish-docker-hub')
  const preflightIndex = publish.indexOf('Docker Hub version-tag preflight')
  const pushIndex = publish.indexOf('docker push')
  assert.ok(preflightIndex >= 0 && pushIndex > preflightIndex)
  assert.match(publish, /repository_status.*200/s)
  assert.match(publish, /404\).*state=absent/s)
  assert.match(publish, /version-tag-conflict|version tag.*exist|already exists/i)
  assert.match(publish, /image_version.*TAG_NAME/s)
  assert.match(publish, /image_revision.*COMMIT_SHA/s)
  assert.match(publish, /image_remote_config.*remote_config_digest/s)
  assert.match(publish, /existing_tag\.outputs\.state == 'verified'/)
  assert.match(publish, /steps\.push_version\.outputs\.state == 'succeeded'/)
  assert.match(publish, /partial/i)
  assert.match(publish, /authentication|authorization/i)
  assert.match(publish, /build-failed|build failure|build failed/i)
  assert.doesNotMatch(publish, /docker push .*--force|force-update|force push/i)
})

test('release command, deployment job, and tag workflow remain separate from image publication', () => {
  const publish = jobBlock('publish-docker-hub')
  const deploy = jobBlock('deploy-release')
  assert.equal(packageJson.scripts.release, 'node scripts/release.mjs')
  assert.doesNotMatch(releaseSource, /docker(?:\s+login|\s+build|\s+push)|docker\.io|DOCKER_(?:USERNAME|PASSWORD)/i)
  assert.match(deploy, /needs: validate-tag/)
  assert.doesNotMatch(deploy, /publish-docker-hub/)
  assert.doesNotMatch(publish, /gh-pages|netlify deploy|npm publish|yarn publish/i)
  assert.match(publish, /no application deployment was performed/i)
  assert.doesNotMatch(publish, /git (?:tag|push)|force-push/i)
})
