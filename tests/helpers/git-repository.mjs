import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const initialChangelog =
  '## [Unreleased]\n\n- Exercise release preparation in an isolated repository.\n'

export async function createGitRepository(t, {
  packageVersion = '0.0.0',
  changelog = initialChangelog,
} = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'tmx-release-test-'))
  const root = path.join(directory, 'worktree')
  const remote = path.join(directory, 'origin.git')
  await mkdir(root)
  t.after(() => rm(directory, { recursive: true, force: true }))

  const git = (cwd, args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  const bareGit = (args) =>
    execFileSync('git', ['--git-dir', remote, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()

  git(root, ['init', '--initial-branch=main'])
  git(root, ['config', 'user.name', 'Release Test'])
  git(root, ['config', 'user.email', 'release-test@example.invalid'])
  await writeFile(
    path.join(root, 'package.json'),
    `${JSON.stringify({ name: 'temporary-release-test', version: packageVersion }, null, 2)}\n`,
  )
  await writeFile(path.join(root, 'CHANGELOG.md'), changelog)
  git(root, ['add', '--', 'package.json', 'CHANGELOG.md'])
  git(root, ['commit', '-m', 'Initial test state'])
  git(directory, ['init', '--bare', '--initial-branch=main', remote])
  git(root, ['remote', 'add', 'origin', remote])
  git(root, ['push', '--set-upstream', 'origin', 'main'])

  return {
    root,
    remote,
    git: (args) => git(root, args),
    bareGit,
  }
}
