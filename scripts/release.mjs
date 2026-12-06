#!/usr/bin/env node

import { access, readFile, rename, stat, writeFile, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout, stderr } from 'node:process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/
const RELEASE_TAG_PATTERN = /^v(.+)$/
const RELEASE_FILES = ['package.json', 'CHANGELOG.md']

export function parseSemVer(version) {
  const match = SEMVER_PATTERN.exec(version)
  if (!match) return null

  return {
    major: BigInt(match[1]),
    minor: BigInt(match[2]),
    patch: BigInt(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
    build: match[5] ? match[5].split('.') : [],
    text: version,
  }
}

function compareIdentifiers(left, right) {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) {
    const leftNumber = BigInt(left)
    const rightNumber = BigInt(right)
    return leftNumber < rightNumber ? -1 : leftNumber > rightNumber ? 1 : 0
  }
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
  return left < right ? -1 : left > right ? 1 : 0
}

export function compareSemVerPrecedence(left, right) {
  const a = typeof left === 'string' ? parseSemVer(left) : left
  const b = typeof right === 'string' ? parseSemVer(right) : right
  if (!a || !b) throw new Error('Cannot compare an invalid SemVer version.')

  for (const component of ['major', 'minor', 'patch']) {
    if (a[component] !== b[component]) return a[component] < b[component] ? -1 : 1
  }
  if (a.prerelease.length === 0 || b.prerelease.length === 0) {
    if (a.prerelease.length !== b.prerelease.length) {
      return a.prerelease.length === 0 ? 1 : -1
    }
    return 0
  }
  const sharedLength = Math.min(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < sharedLength; index += 1) {
    const result = compareIdentifiers(a.prerelease[index], b.prerelease[index])
    if (result !== 0) return result
  }
  return a.prerelease.length < b.prerelease.length
    ? -1
    : a.prerelease.length > b.prerelease.length
      ? 1
      : 0
}

export function selectLatestVersionTag(tags) {
  const candidates = tags.flatMap((tag) => {
    const match = RELEASE_TAG_PATTERN.exec(tag)
    const parsed = match ? parseSemVer(match[1]) : null
    return parsed ? [{ tag, parsed }] : []
  })
  if (candidates.length === 0) return null

  let latest = candidates[0]
  for (const candidate of candidates.slice(1)) {
    if (compareSemVerPrecedence(candidate.parsed, latest.parsed) > 0) latest = candidate
  }

  const tied = candidates.filter(
    (candidate) => compareSemVerPrecedence(candidate.parsed, latest.parsed) === 0,
  )
  if (tied.length === 1) return tied[0].tag

  const canonical = tied.filter((candidate) => candidate.parsed.build.length === 0)
  if (canonical.length === 1) return canonical[0].tag

  throw new Error(
    `Version tags have equal SemVer precedence and cannot be selected unambiguously: ${tied
      .map(({ tag }) => tag)
      .sort()
      .join(', ')}.`,
  )
}

export function bumpVersion(version, bump) {
  const parsed = parseSemVer(version)
  if (!parsed) throw new Error(`Invalid package version "${version}".`)
  if (!['major', 'minor', 'patch'].includes(bump)) {
    throw new Error('Choose exactly one release bump: major, minor, or patch.')
  }

  const major = bump === 'major' ? parsed.major + 1n : parsed.major
  const minor = bump === 'minor' ? parsed.minor + 1n : bump === 'major' ? 0n : parsed.minor
  const patch =
    bump === 'patch' ? parsed.patch + 1n : bump === 'major' || bump === 'minor' ? 0n : parsed.patch
  return `${major}.${minor}.${patch}`
}

export function extractUnreleased(changelog) {
  const headingPattern = /^## \[Unreleased\][ \t]*$/gm
  const headings = [...changelog.matchAll(headingPattern)]
  if (headings.length !== 1) {
    throw new Error(
      headings.length === 0
        ? 'CHANGELOG.md must contain exactly one level-two "## [Unreleased]" heading.'
        : 'CHANGELOG.md contains more than one "## [Unreleased]" heading.',
    )
  }

  const heading = headings[0]
  const contentStart = heading.index + heading[0].length
  const nextHeadingPattern = /^## (?!#)[^\r\n]*$/gm
  nextHeadingPattern.lastIndex = contentStart
  const nextHeading = nextHeadingPattern.exec(changelog)
  const contentEnd = nextHeading ? nextHeading.index : changelog.length
  const content = changelog.slice(contentStart, contentEnd).replace(/^\r?\n/, '').trim()
  if (!content) {
    throw new Error(
      'CHANGELOG.md has an empty "## [Unreleased]" section; add non-whitespace release notes before releasing.',
    )
  }
  return { content, headingIndex: heading.index, contentEnd }
}

export function releaseChangelog(changelog, version, date) {
  const { content, headingIndex, contentEnd } = extractUnreleased(changelog)
  const prefix = changelog.slice(0, headingIndex)
  const suffix = changelog.slice(contentEnd).replace(/^\r?\n/, '')
  const tail = suffix ? `\n\n${suffix.replace(/\s+$/, '')}\n` : '\n'
  return {
    content,
    changelog: `${prefix}## [Unreleased]\n\n## [${version}] - ${date}\n\n${content}${tail}`,
  }
}

function defaultExecute(cwd, command, args, { inherit = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  }
}

function runChecked(execute, cwd, command, args, options = {}) {
  const result = execute(cwd, command, args, options)
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || result.stderr?.trim() || `exit code ${result.status}`
    throw new Error(`${command} ${args.join(' ')} failed: ${detail}`)
  }
  return result.stdout.trim()
}

function git(execute, cwd, args, options) {
  return runChecked(execute, cwd, 'git', args, options)
}

async function assertWritableFile(root, filename) {
  const filePath = path.join(root, filename)
  try {
    await access(filePath, constants.R_OK | constants.W_OK)
    const info = await stat(filePath)
    if ((info.mode & 0o222) === 0) throw new Error('no write permission bits are set')
    return await readFile(filePath, 'utf8')
  } catch (error) {
    throw new Error(`${filename} must exist and be readable/writable: ${error.message}`)
  }
}

function parsePackageJson(source) {
  let metadata
  try {
    metadata = JSON.parse(source)
  } catch (error) {
    throw new Error(`package.json is not valid JSON: ${error.message}`)
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('package.json must contain a top-level object.')
  }
  if (typeof metadata.version !== 'string' || !parseSemVer(metadata.version)) {
    throw new Error('package.json must have a valid top-level SemVer version.')
  }
  return metadata
}

async function preflight(root, execute) {
  const repositoryRoot = git(execute, root, ['rev-parse', '--show-toplevel'])
  if (path.resolve(repositoryRoot) !== path.resolve(root)) {
    throw new Error(`Run the release command from the repository root (${repositoryRoot}).`)
  }

  const status = git(execute, root, ['status', '--porcelain', '--untracked-files=all'])
  if (status) throw new Error('The worktree is not clean. Commit or remove changes before releasing.')

  for (const marker of [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply',
    'BISECT_LOG',
  ]) {
    const markerPath = git(execute, root, ['rev-parse', '--git-path', marker])
    try {
      await access(path.resolve(root, markerPath))
      throw new Error(
        `A Git operation is in progress (${marker}). Finish or abort it manually before releasing.`,
      )
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  let branch
  try {
    branch = git(execute, root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  } catch {
    throw new Error('HEAD is detached. Check out the release branch before running yarn release.')
  }

  let upstream
  try {
    upstream = git(execute, root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])
  } catch {
    throw new Error(`Branch "${branch}" has no configured upstream. Set one before releasing.`)
  }

  let remote
  let upstreamBranch
  try {
    remote = git(execute, root, ['config', '--get', `branch.${branch}.remote`])
    const mergeRef = git(execute, root, ['config', '--get', `branch.${branch}.merge`])
    if (!mergeRef.startsWith('refs/heads/')) throw new Error(`unexpected upstream ref ${mergeRef}`)
    upstreamBranch = mergeRef.slice('refs/heads/'.length)
  } catch (error) {
    throw new Error(`Could not resolve the configured upstream "${upstream}": ${error.message}`)
  }
  if (!remote || remote === '.') {
    throw new Error('The branch upstream must be a configured remote, not a local-only branch.')
  }

  const packageSource = await assertWritableFile(root, 'package.json')
  const changelogSource = await assertWritableFile(root, 'CHANGELOG.md')
  const metadata = parsePackageJson(packageSource)
  const unreleased = extractUnreleased(changelogSource)

  try {
    git(execute, root, ['fetch', '--tags', remote], { inherit: true })
  } catch (error) {
    throw new Error(`Could not fetch upstream "${remote}"; no release files were changed. ${error.message}`)
  }

  const counts = git(execute, root, ['rev-list', '--left-right', '--count', `HEAD...${upstream}`])
    .split(/\s+/)
    .map(Number)
  if (counts.length !== 2 || counts[0] !== 0 || counts[1] !== 0) {
    throw new Error(
      `Branch "${branch}" is not synchronized with "${upstream}" (ahead ${counts[0] ?? '?'}, behind ${counts[1] ?? '?'}). Synchronize it manually before releasing.`,
    )
  }

  const tags = git(execute, root, ['tag', '--list'])
    .split(/\r?\n/)
    .filter(Boolean)
  const latestTag = selectLatestVersionTag(tags)
  let baseVersion
  if (latestTag) {
    baseVersion = latestTag.slice(1)
    if (metadata.version !== baseVersion) {
      throw new Error(
        `package.json version ${metadata.version} does not match the greatest SemVer tag ${latestTag}. Reconcile the version source before releasing.`,
      )
    }
  } else {
    if (metadata.version !== '0.0.0') {
      throw new Error(
        `No v-prefixed SemVer tags exist, so the initial package version must be 0.0.0 (found ${metadata.version}).`,
      )
    }
    baseVersion = '0.0.0'
  }

  return {
    root,
    branch,
    remote,
    upstreamBranch,
    baseVersion,
    packageSource,
    changelogSource,
    changelogSummary: unreleased.content,
  }
}

function checkTagConflict(context, tagName, execute) {
  const local = execute(context.root, 'git', ['show-ref', '--verify', '--quiet', `refs/tags/${tagName}`])
  if (!local.error && local.status === 0) {
    throw new Error(`Local tag ${tagName} already exists. Resolve the tag conflict before releasing.`)
  }
  if (local.error || (local.status !== 1 && local.status !== 0)) {
    throw new Error(`Could not verify local tag ${tagName}.`)
  }
  checkRemoteTagConflict(context, tagName, execute)
}

function checkRemoteTagConflict(context, tagName, execute) {
  const remote = execute(context.root, 'git', [
    'ls-remote',
    '--exit-code',
    '--tags',
    '--refs',
    context.remote,
    `refs/tags/${tagName}`,
  ])
  if (!remote.error && remote.status === 0 && remote.stdout.trim()) {
    throw new Error(`Remote tag ${tagName} already exists on ${context.remote}; it will not be overwritten.`)
  }
  if (remote.error || (remote.status !== 2 && remote.status !== 0)) {
    const detail = remote.error?.message || remote.stderr?.trim() || `exit code ${remote.status}`
    throw new Error(`Could not verify whether ${context.remote} already has ${tagName}: ${detail}`)
  }
}

async function writeReleaseFiles(context, nextVersion, date, execute) {
  const { content, changelog } = releaseChangelog(
    context.changelogSource,
    nextVersion,
    date,
  )
  const metadata = parsePackageJson(context.packageSource)
  metadata.version = nextVersion
  const packageSource = `${JSON.stringify(metadata, null, 2)}\n`
  const packagePath = path.join(context.root, 'package.json')
  const changelogPath = path.join(context.root, 'CHANGELOG.md')
  const suffix = `${process.pid}-${Date.now()}`
  const packageTemp = `${packagePath}.${suffix}.tmp`
  const changelogTemp = `${changelogPath}.${suffix}.tmp`
  let packageReplaced = false
  try {
    await writeFile(packageTemp, packageSource, { flag: 'wx' })
    await writeFile(changelogTemp, changelog, { flag: 'wx' })
    await rename(packageTemp, packagePath)
    packageReplaced = true
    await rename(changelogTemp, changelogPath)
  } catch (error) {
    if (packageReplaced) {
      try {
        await writeFile(packagePath, context.packageSource)
      } catch {
        // Keep the original write failure as the actionable error.
      }
    }
    throw new Error(`Could not prepare release files: ${error.message}`)
  } finally {
    await Promise.all(
      [packageTemp, changelogTemp].map((filename) => unlink(filename).catch(() => {})),
    )
  }
  context.packageSource = packageSource
  context.changelogSource = changelog
  return content
}

function summarizeChangelog(content) {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*#]+\s*/, ''))
    .find(Boolean)
}

async function promptForBump(ask, output) {
  const choices = 'major, minor, or patch'
  while (true) {
    const answer = (await ask(`Choose a release bump (${choices}): `)).trim().toLowerCase()
    if (['major', 'minor', 'patch'].includes(answer)) return answer
    if (!answer) throw new Error('Release bump selection was cancelled.')
    output('Invalid choice. Enter major, minor, or patch.\n')
  }
}

function makeSummary(context, bump, nextVersion, summary, tagName) {
  return [
    'Release summary',
    `Selected bump: ${bump}`,
    `Current version: ${context.baseVersion}`,
    `Next version: ${nextVersion}`,
    `Changelog summary: ${summarizeChangelog(summary)}`,
    `Commit: chore(release): ${tagName}`,
    `Files: ${RELEASE_FILES.join(', ')}`,
    `Annotated tag: ${tagName}`,
    `Upstream: ${context.remote}/${context.upstreamBranch}`,
    `Push order: commit to ${context.remote}/${context.upstreamBranch}, then tag ${tagName}`,
  ].join('\n')
}

async function confirm(summary, ask, output) {
  output(`${summary}\n`)
  const answer = (await ask('Create the release commit, annotated tag, and push them? (yes/no): '))
    .trim()
    .toLowerCase()
  return answer === 'yes' || answer === 'y'
}

function runReleaseGit(context, args, execute, options = {}) {
  return git(execute, context.root, args, options)
}

async function commitTagAndPush(context, tagName, execute, output) {
  runReleaseGit(context, ['add', '--', ...RELEASE_FILES], execute, { inherit: true })
  runReleaseGit(
    context,
    ['commit', '-m', `chore(release): ${tagName}`],
    execute,
    { inherit: true },
  )
  const commit = runReleaseGit(context, ['rev-parse', 'HEAD'], execute)

  checkTagConflict(context, tagName, execute)
  runReleaseGit(context, ['tag', '-a', tagName, '-m', `Release ${tagName}`], execute, {
    inherit: true,
  })
  output(`Created release commit ${commit} and annotated tag ${tagName} locally.\n`)

  try {
    runReleaseGit(
      context,
      ['push', context.remote, `HEAD:refs/heads/${context.upstreamBranch}`],
      execute,
      { inherit: true },
    )
  } catch (error) {
    output(
      `Release commit/tag are preserved locally. Commit push failed. Check whether ${context.remote}/${context.upstreamBranch} received the commit; if not, retry the branch push first with:\n  git push ${context.remote} HEAD:refs/heads/${context.upstreamBranch}\nAfter the branch contains the release commit, push its existing tag with:\n  git push ${context.remote} ${tagName}\nError: ${error.message}\n`,
    )
    return { committed: true, tagged: true, commitPushed: false, tagPushed: false }
  }
  output(`Pushed release commit ${commit} to ${context.remote}/${context.upstreamBranch}.\n`)

  try {
    runReleaseGit(context, ['push', context.remote, tagName], execute, { inherit: true })
  } catch (error) {
    output(
      `Commit push succeeded, but tag push failed. The local annotated tag and commit are preserved. Retry only the existing tag with:\n  git push ${context.remote} ${tagName}\nError: ${error.message}\n`,
    )
    return { committed: true, tagged: true, commitPushed: true, tagPushed: false }
  }
  output(`Pushed annotated tag ${tagName} to ${context.remote}.\n`)
  return { committed: true, tagged: true, commitPushed: true, tagPushed: true }
}

export async function runRelease({
  root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  execute = defaultExecute,
  ask,
  output = (text) => stdout.write(text),
  date = new Date().toISOString().slice(0, 10),
} = {}) {
  if (typeof ask !== 'function') throw new Error('An interactive prompt is required.')
  const context = await preflight(path.resolve(root), execute)
  const bump = await promptForBump(ask, output)
  const nextVersion = bumpVersion(context.baseVersion, bump)
  const tagName = `v${nextVersion}`
  checkTagConflict(context, tagName, execute)

  runChecked(execute, context.root, 'yarn', ['test:release'], { inherit: true })
  runChecked(execute, context.root, 'yarn', ['lint'], { inherit: true })
  runChecked(execute, context.root, 'yarn', ['build'], { inherit: true })
  const summaryText = await writeReleaseFiles(context, nextVersion, date, execute)
  const summary = makeSummary(context, bump, nextVersion, summaryText, tagName)
  if (!(await confirm(summary, ask, output))) {
    output('Release cancelled. Prepared package.json and CHANGELOG.md changes were left for review; no commit, tag, or push was created.\n')
    return { cancelled: true, tagName }
  }

  return { cancelled: false, tagName, ...(await commitTagAndPush(context, tagName, execute, output)) }
}

export async function main() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('yarn release requires an interactive terminal.')
  }
  const readline = createInterface({ input: stdin, output: stdout })
  try {
    const result = await runRelease({
      ask: (question) => readline.question(question),
    })
    if (!result.cancelled && (!result.commitPushed || !result.tagPushed)) process.exitCode = 1
  } finally {
    readline.close()
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    stderr.write(`Release failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
