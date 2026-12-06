import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import test from 'node:test'
import {
  bumpVersion,
  compareSemVerPrecedence,
  extractUnreleased,
  releaseChangelog,
  runRelease,
  selectLatestVersionTag,
} from '../scripts/release.mjs'
import { createGitRepository } from './helpers/git-repository.mjs'

const originalChangelog =
  '## [Unreleased]\n\n- Add a safe test release command.\n- Preserve the deployment gate.\n'

function commandRunner(repository, { fail = '', events = [] } = {}) {
  return (cwd, command, args, options = {}) => {
    events.push({ command, args: [...args] })
    if (command === 'yarn') {
      assert.equal(cwd, repository.root)
      if (fail === args[0]) {
        return { status: 1, stdout: '', stderr: `${args[0]} failed`, error: undefined }
      }
      return { status: 0, stdout: '', stderr: '', error: undefined }
    }

    const result = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    })
    return {
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      error: result.error,
    }
  }
}

function answerWith(answers, prompts = []) {
  return async (prompt) => {
    prompts.push(prompt)
    if (answers.length === 0) throw new Error('Unexpected extra prompt')
    return answers.shift()
  }
}

test('major, minor, and patch bumps produce stable SemVer versions', () => {
  assert.equal(bumpVersion('0.0.0', 'major'), '1.0.0')
  assert.equal(bumpVersion('0.0.0', 'minor'), '0.1.0')
  assert.equal(bumpVersion('0.0.0', 'patch'), '0.0.1')
  assert.equal(bumpVersion('1.8.9-rc.2+build.5', 'patch'), '1.8.10')
  assert.equal(bumpVersion('1.8.9', 'minor'), '1.9.0')
  assert.equal(bumpVersion('1.8.9', 'major'), '2.0.0')
  assert.throws(() => bumpVersion('01.0.0', 'patch'), /Invalid package version/)
  assert.throws(() => bumpVersion('1.0.0', 'pre'), /Choose exactly one/)
})

test('interactive release accepts each of the three named bump choices', async (t) => {
  for (const [bump, expected] of [
    ['major', '1.0.0'],
    ['minor', '0.1.0'],
    ['patch', '0.0.1'],
  ]) {
    const repository = await createGitRepository(t, { changelog: originalChangelog })
    const prompts = []
    const output = []
    const result = await runRelease({
      root: repository.root,
      execute: commandRunner(repository),
      ask: answerWith([bump, 'no'], prompts),
      output: (message) => output.push(message),
      date: '2026-12-05',
    })
    assert.equal(result.tagName, `v${expected}`)
    assert.equal(result.cancelled, true)
    assert.match(prompts[0], /major, minor, or patch/)
    assert.match(output.join(''), new RegExp(`Selected bump: ${bump}`))
    assert.match(output.join(''), new RegExp(`Next version: ${expected.replaceAll('.', '\\.')}`))
    assert.equal(repository.git(['log', '-1', '--format=%s']), 'Initial test state')
  }
})

test('SemVer precedence compares prereleases correctly and ignores build metadata', () => {
  assert.equal(compareSemVerPrecedence('1.0.0-alpha.2', '1.0.0-alpha.10'), -1)
  assert.equal(compareSemVerPrecedence('1.0.0-alpha', '1.0.0'), -1)
  assert.equal(compareSemVerPrecedence('1.0.0+build.1', '1.0.0+build.2'), 0)
  assert.equal(
    selectLatestVersionTag(['v1.0.0+build.2', 'v1.0.0', 'v0.9.99', 'not-a-version']),
    'v1.0.0',
  )
})

test('SemVer precedence ties select a unique canonical tag or fail closed', () => {
  assert.equal(
    selectLatestVersionTag(['v2.1.0+build.1', 'v2.1.0+build.2', 'v2.1.0']),
    'v2.1.0',
  )
  assert.throws(
    () => selectLatestVersionTag(['v2.1.0+build.1', 'v2.1.0+build.2']),
    /equal SemVer precedence.*cannot be selected unambiguously/,
  )
})

test('changelog extraction transfers Unreleased content under a dated version heading', () => {
  const { content, changelog } = releaseChangelog(
    `${originalChangelog}\n## [0.0.0] - 2020-01-01\n\n- Older entry.\n`,
    '0.0.1',
    '2026-12-05',
  )
  assert.equal(content, '- Add a safe test release command.\n- Preserve the deployment gate.')
  assert.match(changelog, /^## \[Unreleased\]\n\n## \[0\.0\.1\] - 2026-12-05/m)
  assert.match(changelog, /- Preserve the deployment gate\.\n\n## \[0\.0\.0\]/)
  assert.equal(extractUnreleased('## [Unreleased]\n\n- Meaningful note.\n').content, '- Meaningful note.')
})

test('missing, malformed, duplicate, and empty Unreleased sections are rejected', () => {
  for (const changelog of [
    '# Changelog\n\n- No Unreleased heading.\n',
    '### [Unreleased]\n\n- Wrong heading level.\n',
    '## Unreleased\n\n- Missing brackets.\n',
    '## [Unreleased]\n\n## [Unreleased]\n\n- Duplicate.\n',
    '## [Unreleased]\n \n\t\n## [1.0.0] - 2026-01-01\n',
  ]) {
    assert.throws(() => extractUnreleased(changelog), /CHANGELOG\.md/)
  }
})

test('release tests, lint, and build pass before either release file is written', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const filesBefore = await Promise.all(
    ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
  )
  const events = []
  const execute = (cwd, command, args, options) => {
    if (command === 'yarn') {
      assert.equal(
        readFileSync(`${cwd}/package.json`, 'utf8'),
        `${JSON.stringify({ name: 'temporary-release-test', version: '0.0.0' }, null, 2)}\n`,
      )
      assert.equal(readFileSync(`${cwd}/CHANGELOG.md`, 'utf8'), originalChangelog)
    }
    return commandRunner(repository, { events })(cwd, command, args, options)
  }
  const prompts = []
  const messages = []
  const result = await runRelease({
    root: repository.root,
    execute,
    ask: answerWith(['patch', 'no'], prompts),
    output: (message) => messages.push(message),
    date: '2026-12-05',
  })

  assert.equal(result.cancelled, true)
  assert.deepEqual(
    events.filter(({ command }) => command === 'yarn').map(({ args }) => args[0]),
    ['test:release', 'lint', 'build'],
  )
  assert.equal(prompts.length, 2)
  assert.match(prompts[0], /major, minor, or patch/)
  assert.match(messages.join(''), /Selected bump: patch/)
  assert.match(messages.join(''), /Current version: 0\.0\.0/)
  assert.match(messages.join(''), /Next version: 0\.0\.1/)
  assert.match(messages.join(''), /Push order:/)
  assert.deepEqual(
    await Promise.all(
      ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
    ),
    [
      `${JSON.stringify({ name: 'temporary-release-test', version: '0.0.1' }, null, 2)}\n`,
      `## [Unreleased]\n\n## [0.0.1] - 2026-12-05\n\n${originalChangelog
        .split('\n')
        .slice(2)
        .join('\n')
        .trim()}\n`,
    ],
  )
  assert.deepEqual(filesBefore[0], `${JSON.stringify({ name: 'temporary-release-test', version: '0.0.0' }, null, 2)}\n`)
  assert.equal(repository.git(['log', '-1', '--format=%s']), 'Initial test state')
  assert.equal(repository.git(['tag', '--list']), '')
  assert.doesNotMatch(events.map(({ args }) => args.join(' ')).join('\n'), /push/)
})

test('test, lint, or build failure leaves package.json and CHANGELOG.md untouched', async (t) => {
  for (const failingCheck of ['test:release', 'lint', 'build']) {
    const repository = await createGitRepository(t, { changelog: originalChangelog })
    const filesBefore = await Promise.all(
      ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
    )
    const events = []
    await assert.rejects(
      runRelease({
        root: repository.root,
        execute: commandRunner(repository, { fail: failingCheck, events }),
        ask: answerWith(['patch']),
        output: () => {},
      }),
      new RegExp(`${failingCheck} failed`),
    )
    assert.deepEqual(
      await Promise.all(
        ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
      ),
      filesBefore,
    )
    assert.deepEqual(
      events.filter(({ command }) => command === 'yarn').map(({ args }) => args[0]),
      failingCheck === 'test:release'
        ? ['test:release']
        : failingCheck === 'lint'
          ? ['test:release', 'lint']
          : ['test:release', 'lint', 'build'],
    )
  }
})

test('confirmed release commits only the release files, annotates the tag, then pushes commit before tag', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const events = []
  const prompts = []
  const output = []
  const timeline = []
  const baseExecute = commandRunner(repository, { events })
  const execute = (cwd, command, args, options) => {
    if (
      command === 'git' &&
      (['add', 'commit', 'push'].includes(args[0]) || (args[0] === 'tag' && args[1] === '-a'))
    ) {
      timeline.push(`git ${args[0]}`)
    }
    return baseExecute(cwd, command, args, options)
  }
  const result = await runRelease({
    root: repository.root,
    execute,
    ask: async (prompt) => {
      prompts.push(prompt)
      timeline.push(prompt.includes('Create the release commit') ? 'final-confirmation' : 'bump-choice')
      return prompt.includes('Create the release commit') ? 'yes' : 'patch'
    },
    output: (message) => output.push(message),
    date: '2026-12-05',
  })

  assert.equal(result.cancelled, false)
  assert.equal(result.commitPushed, true)
  assert.equal(result.tagPushed, true)
  assert.equal(repository.git(['cat-file', '-t', 'refs/tags/v0.0.1']), 'tag')
  assert.equal(repository.git(['rev-parse', 'v0.0.1^{}']), repository.git(['rev-parse', 'HEAD']))
  assert.equal(repository.bareGit(['rev-parse', 'refs/heads/main']), repository.git(['rev-parse', 'HEAD']))
  assert.equal(repository.bareGit(['rev-parse', 'refs/tags/v0.0.1^{}']), repository.git(['rev-parse', 'HEAD']))
  assert.deepEqual(
    events.filter(({ command, args }) => command === 'git' && args[0] === 'push').map(({ args }) => args.slice(1)),
    [
      ['origin', 'HEAD:refs/heads/main'],
      ['origin', 'v0.0.1'],
    ],
  )
  const finalPrompt = timeline.indexOf('final-confirmation')
  const firstMutation = timeline.findIndex((entry) => entry.startsWith('git '))
  assert.ok(finalPrompt >= 0 && finalPrompt < firstMutation, JSON.stringify(timeline))
  assert.match(output.join(''), /Push order: commit to origin\/main, then tag v0\.0\.1/)
  assert.equal(repository.git(['show', '--format=', '--name-only', 'HEAD']).split('\n').filter(Boolean).sort().join(','), 'CHANGELOG.md,package.json')
})

test('tag-push failure preserves local commit/tag and prints exact recovery command', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const events = []
  const output = []
  const execute = (cwd, command, args, options = {}) => {
    if (command === 'git' && args[0] === 'push' && args[2] === 'v0.0.1') {
      events.push({ command, args: [...args] })
      return { status: 1, stdout: '', stderr: 'simulated tag rejection', error: undefined }
    }
    return commandRunner(repository, { events })(cwd, command, args, options)
  }
  const result = await runRelease({
    root: repository.root,
    execute,
    ask: answerWith(['patch', 'yes']),
    output: (message) => output.push(message),
    date: '2026-12-05',
  })

  assert.equal(result.commitPushed, true)
  assert.equal(result.tagPushed, false)
  assert.equal(repository.git(['cat-file', '-t', 'refs/tags/v0.0.1']), 'tag')
  assert.equal(repository.bareGit(['rev-parse', 'refs/heads/main']), repository.git(['rev-parse', 'HEAD']))
  assert.throws(() => repository.bareGit(['rev-parse', 'refs/tags/v0.0.1']))
  assert.match(output.join(''), /git push origin v0\.0\.1/)
  assert.match(output.join(''), /local annotated tag and commit are preserved/)
})

test('commit-push failure keeps local recovery state and prints ordered retry instructions', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const output = []
  const events = []
  const baseExecute = commandRunner(repository, { events })
  const execute = (cwd, command, args, options = {}) => {
    if (command === 'git' && args[0] === 'push' && args[2] === 'HEAD:refs/heads/main') {
      events.push({ command, args: [...args] })
      return { status: 1, stdout: '', stderr: 'simulated branch rejection', error: undefined }
    }
    return baseExecute(cwd, command, args, options)
  }
  const result = await runRelease({
    root: repository.root,
    execute,
    ask: answerWith(['patch', 'yes']),
    output: (message) => output.push(message),
    date: '2026-12-05',
  })

  assert.equal(result.commitPushed, false)
  assert.equal(result.tagPushed, false)
  assert.equal(repository.git(['cat-file', '-t', 'refs/tags/v0.0.1']), 'tag')
  assert.equal(repository.bareGit(['rev-parse', 'refs/heads/main']), repository.git(['rev-parse', 'HEAD~1']))
  assert.match(output.join(''), /git push origin HEAD:refs\/heads\/main/)
  assert.match(output.join(''), /After the branch contains the release commit, push its existing tag/)
  assert.doesNotMatch(events.filter(({ command, args }) => command === 'git' && args[0] === 'push').map(({ args }) => args.join(' ')).join('\n'), /origin v0\.0\.1/)
})

test('unsafe repository state fails before checks or release pushes', async (t) => {
  const scenarios = [
    {
      name: 'dirty worktree',
      prepare: async (repository) => writeFile(`${repository.root}/untracked.txt`, 'dirty'),
      error: /worktree is not clean/,
    },
    {
      name: 'detached HEAD',
      prepare: async (repository) => repository.git(['checkout', '--detach']),
      error: /HEAD is detached/,
    },
    {
      name: 'missing upstream',
      prepare: async (repository) => repository.git(['branch', '--unset-upstream']),
      error: /no configured upstream/,
    },
    {
      name: 'ahead branch',
      prepare: async (repository) => {
        await writeFile(`${repository.root}/extra.txt`, 'ahead')
        repository.git(['add', '--', 'extra.txt'])
        repository.git(['commit', '-m', 'ahead'])
      },
      error: /not synchronized/,
    },
  ]

  for (const scenario of scenarios) {
    const repository = await createGitRepository(t, { changelog: originalChangelog })
    await scenario.prepare(repository)
    const events = []
    await assert.rejects(
      runRelease({
        root: repository.root,
        execute: commandRunner(repository, { events }),
        ask: answerWith(['patch']),
        output: () => {},
      }),
      scenario.error,
      scenario.name,
    )
    assert.equal(events.some(({ command }) => command === 'yarn'), false, scenario.name)
    assert.equal(events.some(({ command, args }) => command === 'git' && args[0] === 'push'), false, scenario.name)
  }
})

test('a tag conflict discovered after preflight stops before checks and file edits', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const filesBefore = await Promise.all(
    ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
  )
  const events = []
  await assert.rejects(
    runRelease({
      root: repository.root,
      execute: commandRunner(repository, { events }),
      ask: async () => {
        repository.git(['tag', 'v0.0.1'])
        return 'patch'
      },
      output: () => {},
    }),
    /Local tag v0\.0\.1 already exists/,
  )
  assert.equal(events.some(({ command }) => command === 'yarn'), false)
  assert.equal(events.some(({ command, args }) => command === 'git' && args[0] === 'push'), false)
  assert.deepEqual(
    await Promise.all(
      ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
    ),
    filesBefore,
  )
})

test('a remote tag conflict discovered after preflight stops before checks and pushes', async (t) => {
  const repository = await createGitRepository(t, { changelog: originalChangelog })
  const events = []
  await assert.rejects(
    runRelease({
      root: repository.root,
      execute: commandRunner(repository, { events }),
      ask: async () => {
        repository.bareGit([
          'update-ref',
          'refs/tags/v0.0.1',
          repository.bareGit(['rev-parse', 'HEAD']),
        ])
        return 'patch'
      },
      output: () => {},
    }),
    /Remote tag v0\.0\.1 already exists/,
  )
  assert.equal(events.some(({ command }) => command === 'yarn'), false)
  assert.equal(events.some(({ command, args }) => command === 'git' && args[0] === 'push'), false)
})

test('fetch failure, package/tag mismatch, and missing initial base fail closed', async (t) => {
  const fetchRepository = await createGitRepository(t, { changelog: originalChangelog })
  fetchRepository.git(['remote', 'set-url', 'origin', `${fetchRepository.remote}-missing`])
  await assert.rejects(
    runRelease({
      root: fetchRepository.root,
      ask: answerWith(['patch']),
      output: () => {},
    }),
    /Could not fetch upstream/,
  )

  const mismatchRepository = await createGitRepository(t, { changelog: originalChangelog })
  await writeFile(
    `${mismatchRepository.root}/package.json`,
    `${JSON.stringify({ name: 'temporary-release-test', version: '1.0.0' }, null, 2)}\n`,
  )
  mismatchRepository.git(['add', '--', 'package.json'])
  mismatchRepository.git(['commit', '-m', 'set package version'])
  mismatchRepository.git(['push', 'origin', 'main'])
  mismatchRepository.git(['tag', 'v1.2.0'])
  mismatchRepository.git(['push', 'origin', 'v1.2.0'])
  await assert.rejects(
    runRelease({
      root: mismatchRepository.root,
      ask: answerWith(['patch']),
      output: () => {},
    }),
    /does not match the greatest SemVer tag/,
  )

  const initialVersionRepository = await createGitRepository(t, {
    packageVersion: '1.0.0',
    changelog: originalChangelog,
  })
  await assert.rejects(
    runRelease({
      root: initialVersionRepository.root,
      ask: answerWith(['patch']),
      output: () => {},
    }),
    /initial package version must be 0\.0\.0/,
  )
})

test('missing, malformed, and empty changelogs fail before lint or file changes', async (t) => {
  const changelogs = [
    '# Changelog\n\n- Missing exact heading.\n',
    '### [Unreleased]\n\n- Wrong level.\n',
    '## [Unreleased]\n\n \t\n## [1.0.0] - 2026-01-01\n',
  ]
  for (const changelog of changelogs) {
    const repository = await createGitRepository(t, { changelog })
    const filesBefore = await Promise.all(
      ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
    )
    const events = []
    await assert.rejects(
      runRelease({
        root: repository.root,
        execute: commandRunner(repository, { events }),
        ask: answerWith(['patch']),
        output: () => {},
      }),
      /CHANGELOG\.md/,
    )
    assert.equal(events.some(({ command }) => command === 'yarn'), false)
    assert.deepEqual(
      await Promise.all(
        ['package.json', 'CHANGELOG.md'].map((file) => readFile(`${repository.root}/${file}`, 'utf8')),
      ),
      filesBefore,
    )
  }
})
