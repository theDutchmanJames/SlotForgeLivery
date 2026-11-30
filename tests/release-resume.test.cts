const test: typeof import('node:test') = require('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  vm: typeof import('node:vm') = require('node:vm'),
  fs: typeof import('node:fs') = require('node:fs');
// The script is TypeScript; vm runs plain JavaScript, so its types are stripped first.
const source = (require('node:module') as typeof import('node:module')).stripTypeScriptTypes(
  fs.readFileSync(require.resolve('../scripts/validate-release-run.cts'), 'utf8')
);
function validate({
  omit = true,
  run = '123',
  status = 'completed',
  missing = '',
  changed = '',
  repo = 'owner/repo'
} = {}) {
  const sha = 'a'.repeat(40),
    jobs = ['sources', 'windows x64', 'linux x64', 'linux arm64']
      .filter(name => name !== missing)
      .map(name => ({ name, conclusion: 'success' }));
  let output = '';
  const customRequire = (name: string) =>
    name === 'node:fs'
      ? { appendFileSync: (_: string, value: string) => (output += value) }
      : name === 'node:child_process'
        ? {
            execFileSync: (command: string, args: string[]) => {
              if (command === 'git') return args[0] === 'diff' ? changed : '';
              assert.equal(command, 'gh');
              return JSON.stringify(
                args[1].includes('/jobs?')
                  ? { jobs }
                  : {
                      status,
                      event: 'workflow_dispatch',
                      path: '.github/workflows/native-release.yml',
                      head_repository: { full_name: repo },
                      head_sha: sha
                    }
              );
            }
          }
        : require(name);
  vm.runInNewContext(source, {
    require: customRequire,
    process: {
      env: {
        OMIT_MACOS: String(omit),
        RESUME_RUN: run,
        GH_REPO: 'owner/repo',
        CURRENT_SHA: 'b'.repeat(40),
        GITHUB_OUTPUT: 'output'
      }
    },
    console: { log() {} }
  });
  return output;
}
test('optional macOS resume still requires a completed exact-source Windows/Linux run', () => {
  assert.equal(validate(), 'sha=' + 'a'.repeat(40) + '\n');
  for (const missing of ['sources', 'windows x64', 'linux x64', 'linux arm64'])
    assert.throws(() => validate({ missing }), /no successful/);
  assert.throws(() => validate({ omit: false }), /mac x64/);
  assert.throws(() => validate({ run: '' }), /completed source run/);
  assert.throws(() => validate({ status: 'in_progress' }), /Wait until/);
  assert.throws(() => validate({ changed: 'src/main.cjs' }), /Runtime or licence changed/);
  assert.throws(() => validate({ repo: 'other/repo' }));
});
