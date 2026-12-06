import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workflowUrl = new URL('../.github/workflows/tag-release.yml', import.meta.url)
const workflow = await readFile(workflowUrl, 'utf8')

function stepIndex(stepName) {
  const index = workflow.indexOf(`- name: ${stepName}`)
  assert.notEqual(index, -1, `workflow is missing step "${stepName}"`)
  return index
}

test('workflow triggers v-tags with only contents write permission', () => {
  assert.match(workflow, /on:\s*\n\s+push:\s*\n\s+tags:\s*\n\s+- ['"]v\*['"]/)
  assert.match(workflow, /^permissions:\n  contents: write\n/m)
  const permissions = workflow
    .split(/^permissions:\n/m)[1]
    ?.split(/^\S/m)[0]
    ?.trim()
  assert.equal(permissions, 'contents: write')
})

test('workflow validates SemVer and resolves the tag to a commit before exact-SHA checkout', () => {
  const regexLiteral = workflow.match(/semver_regex='([^']+)'/)?.[1]
  assert.ok(regexLiteral, 'workflow must define a SemVer validation expression')
  const semver = new RegExp(regexLiteral)
  for (const tag of ['v0.0.0', 'v1.2.3', 'v1.2.3-alpha.1', 'v1.2.3+build.5']) {
    assert.equal(semver.test(tag), true, `${tag} should be accepted`)
  }
  for (const tag of ['1.2.3', 'v01.2.3', 'v1.2', 'v1.2.3-01']) {
    assert.equal(semver.test(tag), false, `${tag} should be rejected`)
  }

  assert.match(workflow, /git rev-parse --verify "\$\{TAG_NAME\}\^\{commit\}"/)
  assert.match(workflow, /git cat-file -t "\$commit_sha"/)
  assert.match(workflow, /ref: \$\{\{ steps\.resolve\.outputs\.commit_sha \}\}/)
  assert.match(workflow, /actual_commit="\$\(git rev-parse HEAD\)"/)
  assert.ok(stepIndex('Validate SemVer tag') < stepIndex('Resolve tag to commit'))
  assert.ok(stepIndex('Resolve tag to commit') < stepIndex('Checkout tagged commit'))
  assert.ok(stepIndex('Checkout tagged commit') < stepIndex('Verify checked out commit'))
})

test('tagged commit lint and build gates run in order before release API work', () => {
  assert.match(workflow, /yarn install --frozen-lockfile/)
  assert.ok(stepIndex('Install dependencies') < stepIndex('Lint tagged commit'))
  assert.ok(stepIndex('Install dependencies') < stepIndex('Test release tooling'))
  assert.ok(stepIndex('Test release tooling') < stepIndex('Lint tagged commit'))
  assert.ok(stepIndex('Lint tagged commit') < stepIndex('Build tagged commit'))
  assert.ok(stepIndex('Build tagged commit') < stepIndex('Create and verify draft release'))
  assert.match(workflow, /node-version-file: \.nvmrc/)
  assert.match(workflow, /cache: yarn/)
})

test('release creation is draft-only, generates notes, and preserves the React singleton gate', () => {
  assert.match(workflow, /draft: true/)
  assert.match(workflow, /generate_release_notes: true/)
  assert.match(workflow, /prerelease: \$prerelease/)
  assert.match(workflow, /This draft is release preparation only and is not production deployment approval/)
  assert.match(workflow, /every active remote confirms compatibility with the React 19 singleton contract, including Moon and Earth/)
  assert.match(workflow, /\.draft == true and \.tag_name == \$tag and \.prerelease == \$prerelease/)
  assert.doesNotMatch(
    workflow,
    /^\s*(?:run:.*(?:yarn deploy|npm publish|gh-pages)|uses:.*(?:deploy|publish))/im,
  )
  assert.doesNotMatch(workflow, /publish:\s*true|yarn deploy|npm publish|gh-pages -d dist/i)
})

test('existing and ambiguous Releases are not duplicated, changed, or published', () => {
  assert.match(workflow, /GET "\$release_by_tag_url"/)
  assert.match(workflow, /Release already exists/)
  assert.match(workflow, /A GitHub Release already exists for \$TAG_NAME; it was left unchanged/)
  assert.match(workflow, /create_status.*409.*create_status.*422/s)
  assert.match(workflow, /Ambiguous release creation/)
  assert.match(workflow, /no retry was attempted/)
  assert.match(workflow, /for attempt in 1 2 3/)
  assert.match(workflow, /sleep "\$attempt"/)
  assert.match(workflow, /created=true/)
  assert.doesNotMatch(workflow, /gh release edit|actions\/create-release|softprops\/action-gh-release/i)
})

test('draft body update can only follow this run’s successful create response', () => {
  const createSuccess = workflow.indexOf('create_status" == "201"')
  const bodyPatch = workflow.indexOf('api_request PATCH "$api_root/releases/$release_id"')
  assert.ok(createSuccess !== -1)
  assert.ok(bodyPatch > createSuccess)
  assert.match(workflow, /The draft was created, but its body could not be updated; it remains a draft and was not published/)
  assert.match(workflow, /generated notes and React singleton gate notice/)
})
