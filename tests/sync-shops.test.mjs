import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { isSharedPath, syncShops } from '../scripts/sync-shops.mjs';

async function fixture(t, variants = {}) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'shop-sync-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const projects = ['zahid', 'sufyan', 'shahzaib'].map(id => ({ id, path: join(dir, id), branch: 'test-sync' }));
  const put = async (id, path, contents) => { const file = join(dir, id, path); await fs.mkdir(join(file, '..'), { recursive: true }); await fs.writeFile(file, contents); };
  const read = (id, path = 'src/app.js') => fs.readFile(join(dir, id, path), 'utf8');
  for (const project of projects) {
    await fs.mkdir(project.path);
    execFileSync('git', ['init', '-q', '-b', project.branch, project.path]);
    await put(project.id, 'src/app.js', variants[project.id] || 'const start = 1;\n\nconst middle = 2;\n\nconst end = 3;\n');
    await put(project.id, 'src/shop.config.js', `export default '${project.id}';\n`);
    await put(project.id, '.env', `PRIVATE_${project.id}`);
    await put(project.id, 'src/styles/palette.css', `/* ${project.id} palette */\n`);
    execFileSync('git', ['-C', project.path, 'add', '.']);
  }
  const configPath = join(dir, 'config.json');
  const stateDirectory = join(dir, 'state');
  await fs.writeFile(configPath, JSON.stringify({ stateDirectory, projects }));
  const run = (id = 'zahid', mode = 'apply') => syncShops({ configPath, sourceRoot: join(dir, id), mode, log() {} });
  await run('zahid', 'init');
  return { dir, put, read, run, configPath, stateDirectory };
}

test('sync previews, then shares a source edit with both shops without touching identity or credentials', async t => {
  const f = await fixture(t);
  const code = (await f.read('zahid')).replace('middle = 2', 'middle = 42');
  await f.put('zahid', 'src/app.js', code);
  await f.put('zahid', 'src/shop.config.js', "export default 'changed identity';\n");
  await f.put('zahid', '.env', 'NEW_PRIVATE_VALUE');
  await f.put('zahid', 'src/styles/palette.css', '/* changed palette */\n');
  assert.equal((await f.run('zahid', 'preview')).writes, 2);
  assert.notEqual(await f.read('sufyan'), code);
  const result = await f.run();
  assert.equal(result.writes, 2);
  for (const id of ['sufyan', 'shahzaib']) {
    assert.equal(await f.read(id), code);
    assert.equal(await f.read(id, '.env'), `PRIVATE_${id}`);
    assert.equal(await f.read(id, 'src/shop.config.js'), `export default '${id}';\n`);
    assert.equal(await f.read(id, 'src/styles/palette.css'), `/* ${id} palette */\n`);
  }
  assert.equal((await f.run()).changes, 0);
  assert.equal((await f.run('sufyan')).changes, 0);
  const manifest = JSON.parse(await fs.readFile(join(result.backup, 'manifest.json')));
  assert.equal(manifest.writes.length, 2);
  assert.match(await fs.readFile(join(result.backup, 'sufyan/src/app.js'), 'utf8'), /middle = 2/);
});

test('three-way sync preserves pre-existing differences and pending target edits for a later reverse sync', async t => {
  const original = Array.from({ length: 30 }, (_, i) => `const line${i} = ${i};`).join('\n') + '\n';
  const f = await fixture(t, { zahid: original, sufyan: original.replace('line0 = 0', 'line0 = 900'), shahzaib: original });
  await f.put('sufyan', 'src/app.js', (await f.read('sufyan')).replace('line29 = 29', 'line29 = 929'));
  await f.put('zahid', 'src/app.js', original.replace('line15 = 15', 'line15 = 515'));
  await f.run();
  const sufyan = await f.read('sufyan');
  assert.match(sufyan, /line0 = 900/);
  assert.match(sufyan, /line15 = 515/);
  assert.match(sufyan, /line29 = 929/);
  await f.run('sufyan');
  for (const id of ['zahid', 'shahzaib']) {
    const code = await f.read(id);
    assert.match(code, /line0 = 0/); // Its initial Sufyan-only difference was not copied.
    assert.match(code, /line15 = 515/);
    assert.match(code, /line29 = 929/); // Its new edit was still pending and propagated.
  }
});

test('one conflicting target prevents writes and baseline advancement in every shop', async t => {
  const f = await fixture(t);
  const stateBefore = await fs.readFile(join(f.stateDirectory, 'state.json'), 'utf8');
  const untouched = await f.read('shahzaib');
  await f.put('zahid', 'src/app.js', untouched.replace('middle = 2', 'middle = 42'));
  await f.put('sufyan', 'src/app.js', untouched.replace('middle = 2', 'middle = 99'));
  await assert.rejects(f.run(), /No files changed.*\nsufyan: src\/app.js/s);
  assert.equal(await f.read('shahzaib'), untouched);
  assert.equal(await fs.readFile(join(f.stateDirectory, 'state.json'), 'utf8'), stateBefore);
});

test('new files and unchanged deletions propagate; deletion of a target edit is blocked', async t => {
  const f = await fixture(t);
  await f.put('sufyan', 'src/new.js', 'export const feature = true;\n');
  await f.run('sufyan');
  assert.equal(await f.read('zahid', 'src/new.js'), 'export const feature = true;\n');
  await fs.unlink(join(f.dir, 'sufyan', 'src/new.js'));
  await f.run('sufyan');
  await assert.rejects(f.read('zahid', 'src/new.js'), { code: 'ENOENT' });
  await f.put('zahid', 'src/app.js', 'modified target\n');
  await fs.unlink(join(f.dir, 'sufyan', 'src/app.js'));
  await assert.rejects(f.run('sufyan'), /independent addition\/deletion/);
  assert.equal(await f.read('zahid'), 'modified target\n');
  assert.match(await f.read('shahzaib'), /middle = 2/);
});

test('a conflicting old variant can be explicitly resolved without resetting the baseline', async t => {
  const original = 'export const result = 1;\n';
  const f = await fixture(t, { zahid: original, sufyan: 'export const result = 2;\n', shahzaib: original });
  await f.put('zahid', 'src/app.js', 'export const result = 3;\n');
  await assert.rejects(f.run(), /overlapping edits/);
  await f.put('sufyan', 'src/app.js', 'export const result = 3;\n');
  await f.run();
  assert.equal(await f.read('shahzaib'), 'export const result = 3;\n');
  assert.equal((await f.run('sufyan')).changes, 0);
});

test('shop names in shared translations and package manifests remain local', async t => {
  const f = await fixture(t);
  for (const id of ['zahid', 'sufyan', 'shahzaib']) {
    await f.put(id, 'src/locales/en/common.json', JSON.stringify({ appName: id, save: 'Save' }, null, 2));
    await f.put(id, 'package.json', JSON.stringify({ name: id, scripts: { test: 'test' } }, null, 2));
    await f.put(id, 'package-lock.json', JSON.stringify({ name: id, lockfileVersion: 3, packages: { '': { name: id, dependencies: { react: '18.3.1' } } } }, null, 2));
  }
  // These additions have distinct identities already, so use a fresh baseline.
  await fs.rm(join(f.stateDirectory, 'state.json'));
  await f.run('zahid', 'init');
  await f.put('zahid', 'src/locales/en/common.json', JSON.stringify({ appName: 'Zahid changed', save: 'Save now' }, null, 2));
  await f.put('zahid', 'package.json', JSON.stringify({ name: 'zahid changed', scripts: { test: 'test', build: 'vite build' } }, null, 2));
  await f.put('zahid', 'package-lock.json', JSON.stringify({ name: 'zahid changed', lockfileVersion: 3, packages: { '': { name: 'zahid changed', dependencies: { react: '18.3.2' } } } }, null, 2));
  await f.run();
  for (const id of ['sufyan', 'shahzaib']) {
    const locale = JSON.parse(await f.read(id, 'src/locales/en/common.json'));
    assert.equal(locale.appName, id);
    assert.equal(locale.save, 'Save now');
    const pkg = JSON.parse(await f.read(id, 'package.json'));
    assert.equal(pkg.name, id);
    assert.equal(pkg.scripts.build, 'vite build');
    const lock = JSON.parse(await f.read(id, 'package-lock.json'));
    assert.equal(lock.name, id);
    assert.equal(lock.packages[''].name, id);
    assert.equal(lock.packages[''].dependencies.react, '18.3.2');
  }
});

test('identity-only translation edits do not appear as shared changes', async t => {
  const f = await fixture(t);
  await f.put('zahid', 'src/locales/en/common.json', JSON.stringify({ appName: 'Zahid', save: 'Save' }));
  await fs.rm(join(f.stateDirectory, 'state.json'));
  await f.run('zahid', 'init');
  await f.put('zahid', 'src/locales/en/common.json', JSON.stringify({ appName: 'New local name', save: 'Save' }));
  assert.equal((await f.run()).changes, 0);
});

test('symlink targets and incorrect branches stop before writing', async t => {
  const f = await fixture(t);
  await f.put('zahid', 'src/app.js', 'new code\n');
  const outside = join(f.dir, 'outside.js');
  await fs.writeFile(outside, 'do not change\n');
  await fs.unlink(join(f.dir, 'sufyan', 'src/app.js'));
  await fs.symlink(outside, join(f.dir, 'sufyan', 'src/app.js'));
  await assert.rejects(f.run(), /Symlink/);
  assert.equal(await fs.readFile(outside, 'utf8'), 'do not change\n');
  await fs.unlink(join(f.dir, 'sufyan', 'src/app.js'));
  execFileSync('git', ['-C', join(f.dir, 'sufyan'), 'symbolic-ref', 'HEAD', 'refs/heads/other']);
  await assert.rejects(f.run(), /switch to configured branch/);
});

test('a second initialization cannot erase existing pending changes', async t => {
  const f = await fixture(t);
  await f.put('zahid', 'src/app.js', 'pending new feature\n');
  await assert.rejects(f.run('zahid', 'init'), /Already initialized/);
  assert.equal((await f.run('zahid', 'preview')).changes, 1);
});

test('the file policy includes shared code and excludes databases, deployment identity, and secrets', () => {
  for (const path of ['src/app/firebase.js', 'src/new/feature.jsx', 'tests/new.test.mjs', 'functions/whatsapp/worker.js', 'whatsapp-gateway/server.js', 'package.json', 'scripts/sync-shops.mjs', 'public/fonts/Shop.ttf']) assert.equal(isSharedPath(path), true, path);
  for (const path of ['../outside.js', '/tmp/out.js', 'src/../out.js', 'src/shop.config.js', 'src/styles/palette.css', '.env', '.env.local', 'functions/whatsapp/.env.example', 'whatsapp-gateway/secrets/key.json', 'whatsapp-gateway/data/session.json', 'whatsapp-gateway/config.js', 'src/service-account.json', 'firestore.rules', '.firebaserc', 'firebase.json', 'index.html', 'vite.config.js', 'public/icon.svg', 'node_modules/a.js', '.git/config']) assert.equal(isSharedPath(path), false, path);
});
