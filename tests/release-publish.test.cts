const test: typeof import('node:test') = require('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  vm: typeof import('node:vm') = require('node:vm');
const fs: typeof import('node:fs') = require('node:fs'),
  crypto: typeof import('node:crypto') = require('node:crypto');
// The script is TypeScript; vm runs plain JavaScript, so its types are stripped first.
const source = (require('node:module') as typeof import('node:module')).stripTypeScriptTypes(
  fs.readFileSync(require.resolve('../scripts/publish-release.cts'), 'utf8')
);
type Release = {
  id: number;
  tag_name: string;
  target_commitish: string;
  draft: boolean;
  assets: { name: string; digest: string }[];
};
function simulate(existing?: Partial<Release> | null, omitMacos = false) {
  const sha = 'a'.repeat(40),
    digest = 'sha256:' + crypto.createHash('sha256').update('fixture').digest('hex');
  let release: Release | null = existing
      ? { id: 1, tag_name: 'v0.32.0', target_commitish: sha, draft: true, assets: [], ...existing }
      : null,
    ref = false;
  const calls: string[][] = [];
  const execFileSync = (command: string, args: string[]) => {
    assert.equal(command, 'gh');
    calls.push(args);
    if (args[0] === 'api') {
      const endpoint = args[1];
      assert(!endpoint.includes('/releases/tags/'), 'Draft lookup must use release ID');
      if (endpoint.endsWith('/releases?per_page=100')) return JSON.stringify(release ? [release] : []);
      if (endpoint.endsWith('/releases') && args.includes('POST')) {
        assert(ref);
        release = { id: 1, tag_name: 'v0.32.0', target_commitish: sha, draft: true, assets: [] };
        return JSON.stringify(release);
      }
      if (endpoint.includes('/git/matching-refs/')) return JSON.stringify(ref ? [{ ref: 'refs/tags/v0.32.0' }] : []);
      if (endpoint.endsWith('/git/refs')) {
        ref = true;
        return '{}';
      }
      if (endpoint.includes('/commits/')) {
        assert(ref, 'Tag must exist before verification');
        return JSON.stringify({ sha });
      }
      if (endpoint.endsWith('/releases/1')) return JSON.stringify(release);
      throw Error(`Unexpected endpoint: ${endpoint}`);
    }
    if (args[1] === 'create') {
      assert(ref);
      release = { id: 1, tag_name: 'v0.32.0', target_commitish: sha, draft: true, assets: [] };
    } else if (args[1] === 'upload') {
      assert(release, 'the draft exists before uploads');
      release.assets.push({ name: (require('node:path') as typeof import('node:path')).basename(args[3]), digest });
    } else if (args[1] === 'edit') {
      assert(release, 'the draft exists before it is published');
      release.draft = false;
    } else throw Error('Unexpected gh command');
    return '';
  };
  const customRequire = (name: string) =>
    name === 'node:fs'
      ? { statSync: () => ({ size: 7 }), readFileSync: () => Buffer.from('fixture') }
      : name === 'node:child_process'
        ? { execFileSync }
        : name === '../package.json'
          ? { version: '0.32.0' }
          : require(name);
  vm.runInNewContext(source, {
    require: customRequire,
    process: { env: { GH_REPO: 'owner/repo', SOURCE_SHA: sha, OMIT_MACOS: String(omitMacos) } },
    console: { log() {} }
  });
  return { release, calls };
}
test('publisher creates the tag, verifies all 21 assets by draft ID, then publishes', () => {
  const { release, calls } = simulate();
  assert(release, 'a release was made');
  assert.equal(release.assets.length, 21);
  assert.equal(release.draft, false);
  const last = calls.at(-1);
  assert(last, 'gh was called');
  assert.equal(last[1], 'edit');
  assert(last.includes('--prerelease=false'));
  assert(last.includes('--latest'));
  const create = calls.find(c => c[1].endsWith('/releases') && c.includes('POST'));
  assert(create, 'the release is created');
  assert(create.includes('draft=true'));
  assert(create.includes('prerelease=false'));
});
test('publisher rejects conflicting draft assets before uploading', () => {
  assert.throws(
    () => simulate({ assets: [{ name: 'SlotForgeLivery-source.tar.gz', digest: 'sha256:wrong' }] }),
    /Existing draft asset differs/
  );
});
test('explicit macOS omission publishes only the 15 verified Windows/Linux/source assets', () => {
  const { release } = simulate(null, true);
  assert(release, 'a release was made');
  assert.equal(release.assets.length, 15);
  assert.equal(release.draft, false);
  assert(release.assets.every(a => !a.name.includes('-mac-')));
  assert(release.assets.some(a => a.name.includes('linux-arm64')));
  assert(release.assets.some(a => a.name.includes('windows-x64')));
});
test('publisher never overwrites a published release or a draft from another commit', () => {
  assert.throws(() => simulate({ draft: false }), /Never overwrite/);
  assert.throws(() => simulate({ target_commitish: 'b'.repeat(40) }), /another source commit/);
});
