#!/usr/bin/env node
// Local, explicit code synchronization. This command never commits, pushes,
// deploys, connects to Firebase, or copies shop records or credentials.
import { promises as fs } from 'node:fs';
import { dirname, resolve, relative, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_FILES = new Set(['package.json', 'package-lock.json']);
const SHARED_ROOTS = ['src/', 'tests/', 'functions/whatsapp/', 'whatsapp-gateway/'];
const LOCAL_FILES = new Set([
  'src/shop.config.js', 'src/styles/palette.css', 'whatsapp-gateway/config.js'
]);
const CODE_EXTENSION = /\.(?:[cm]?js|jsx|ts|tsx|json|css|html|svg|png|jpe?g|webp|gif|avif|woff2?|ttf|txt)$/;

export function isSharedPath(path) {
  if (path.includes('\\') || path.startsWith('/') || path.split('/').some(p => !p || p === '.' || p === '..')) return false;
  if (LOCAL_FILES.has(path)) return false;
  if (path.split('/').some(p => p.startsWith('.') || /^(?:node_modules|dist|data|secrets|imports|coverage)$/i.test(p))) return false;
  if (/(?:service[-_]?account|credentials|private[-_]?key)/i.test(path) || /\.(?:pem|key|p12)$/i.test(path)) return false;
  if (ROOT_FILES.has(path) || path === 'scripts/sync-shops.mjs') return true;
  if (path.startsWith('public/fonts/')) return CODE_EXTENSION.test(path);
  return SHARED_ROOTS.some(prefix => path.startsWith(prefix)) && CODE_EXTENSION.test(path);
}

function git(root, args, encoding = 'utf8') {
  const result = spawnSync('git', ['-C', root, ...args], { encoding, maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`Git failed in ${root}: ${result.error?.message || result.stderr}`);
  return result.stdout;
}
function encode(buffer) { return buffer === null ? null : buffer.toString('base64'); }
function decode(value) { return value === null || value === undefined ? null : Buffer.from(value, 'base64'); }
function same(a, b) { return a === null || b === null ? a === b : a.equals(b); }
function hash(value) { return value === null ? null : createHash('sha256').update(value).digest('hex'); }

// A common translation/dependency edit must not carry another shop's name.
function protectedJson(path) {
  if (/^src\/locales\/[^/]+\/common\.json$/.test(path)) return [['appName']];
  if (path.endsWith('package.json')) return [['name']];
  if (path.endsWith('package-lock.json')) return [['name'], ['packages', '', 'name']];
  return [];
}
function jsonWithoutIdentity(path, buffer) {
  if (buffer === null || protectedJson(path).length === 0) return buffer;
  const data = JSON.parse(buffer.toString('utf8'));
  for (const keys of protectedJson(path)) {
    let parent = data;
    for (const key of keys.slice(0, -1)) parent = parent?.[key];
    if (parent && typeof parent === 'object') delete parent[keys.at(-1)];
  }
  return Buffer.from(JSON.stringify(data, null, 2) + '\n');
}
function restoreIdentity(path, buffer, target) {
  if (buffer === null || target === null || protectedJson(path).length === 0) return buffer;
  const data = JSON.parse(buffer.toString('utf8'));
  const original = JSON.parse(target.toString('utf8'));
  for (const keys of protectedJson(path)) {
    let parent = data;
    let oldParent = original;
    for (const key of keys.slice(0, -1)) {
      parent = parent?.[key];
      oldParent = oldParent?.[key];
    }
    if (parent && oldParent && Object.hasOwn(oldParent, keys.at(-1))) parent[keys.at(-1)] = oldParent[keys.at(-1)];
  }
  return Buffer.from(JSON.stringify(data, null, 2) + '\n');
}
function sharedEqual(path, a, b) { return same(jsonWithoutIdentity(path, a), jsonWithoutIdentity(path, b)); }

export async function mergeChange(path, base, incoming, target) {
  const oldTarget = target;
  base = jsonWithoutIdentity(path, base);
  incoming = jsonWithoutIdentity(path, incoming);
  target = jsonWithoutIdentity(path, target);
  if (same(incoming, target) || same(base, incoming)) return oldTarget;
  if (same(base, target)) return restoreIdentity(path, incoming, oldTarget);
  // Never discard a modified target on deletion, or replace an independently
  // created file. Text edits use Git's three-way merge, including shop variants.
  if (base === null || incoming === null || target === null) throw new Error('independent addition/deletion');
  if ([base, incoming, target].some(value => value.includes(0))) throw new Error('binary file differs');
  const temp = await fs.mkdtemp(join(tmpdir(), 'shop-sync-merge-'));
  try {
    await Promise.all([fs.writeFile(join(temp, 'base'), base), fs.writeFile(join(temp, 'incoming'), incoming), fs.writeFile(join(temp, 'target'), target)]);
    const result = spawnSync('git', ['merge-file', '-p', join(temp, 'target'), join(temp, 'base'), join(temp, 'incoming')], { maxBuffer: 32 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error('overlapping edits');
    return restoreIdentity(path, result.stdout, oldTarget);
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

async function safeRead(root, path) {
  let current = root;
  for (const part of path.split('/')) {
    current = join(current, part);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new Error(`Symlink cannot be synchronized: ${path}`);
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  const stat = await fs.stat(current);
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`);
  return fs.readFile(current);
}
async function snapshot(project) {
  const paths = git(project.path, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(isSharedPath);
  const files = {};
  for (const path of [...new Set(paths)].sort()) {
    const bytes = await safeRead(project.path, path);
    if (bytes !== null) files[path] = encode(bytes);
  }
  return files;
}
async function writeAtomic(path, bytes) {
  await fs.mkdir(dirname(path), { recursive: true });
  const temp = `${path}.shop-sync-${randomUUID()}.tmp`;
  try { await fs.writeFile(temp, bytes); await fs.rename(temp, path); }
  finally { await fs.rm(temp, { force: true }); }
}
async function put(root, path, bytes) {
  if (!isSharedPath(path)) throw new Error(`Refusing private path: ${path}`);
  await safeRead(root, path);
  if (bytes === null) await fs.rm(join(root, path), { force: true });
  else await writeAtomic(join(root, path), bytes);
}

async function loadConfig(path) {
  const config = JSON.parse(await fs.readFile(path, 'utf8'));
  if (!Array.isArray(config.projects) || config.projects.length < 2 || !config.stateDirectory) throw new Error('Configuration requires projects and stateDirectory.');
  const ids = new Set();
  const paths = new Set();
  for (const project of config.projects) {
    if (!/^[a-z0-9-]+$/.test(project.id) || ids.has(project.id)) throw new Error('Project IDs must be unique simple names.');
    project.path = await fs.realpath(resolve(dirname(path), project.path));
    if (paths.has(project.path)) throw new Error('Project paths must be different.');
    ids.add(project.id); paths.add(project.path);
    const top = await fs.realpath(git(project.path, ['rev-parse', '--show-toplevel']).trim());
    if (top !== project.path) throw new Error(`${project.id} must point to a repository root.`);
    if (project.branch && git(project.path, ['branch', '--show-current']).trim() !== project.branch) throw new Error(`${project.id}: switch to configured branch ${project.branch} before syncing.`);
    if (project.remote && git(project.path, ['remote', 'get-url', 'origin']).trim() !== project.remote) throw new Error(`${project.id}: origin does not match the configured repository.`);
  }
  config.stateDirectory = resolve(dirname(path), config.stateDirectory);
  // Snapshots/backups are local code, kept outside the shared file set.
  for (const project of config.projects) {
    const inside = relative(project.path, config.stateDirectory);
    const outside = inside === '..' || inside.startsWith('../') || isAbsolute(inside);
    if (!inside || (!outside && inside !== '.shop-sync' && !inside.startsWith('.shop-sync/'))) throw new Error('Place state outside repositories or in .shop-sync/.');
  }
  return config;
}

export async function syncShops({ configPath = join(SCRIPT_ROOT, 'shop-sync.local.json'), sourceRoot = SCRIPT_ROOT, mode = 'preview', log = console.log } = {}) {
  const config = await loadConfig(resolve(configPath));
  const sourcePath = await fs.realpath(sourceRoot);
  const source = config.projects.find(project => project.path === sourcePath);
  if (!source) throw new Error('The source repository is not in shop-sync.local.json.');
  await fs.mkdir(config.stateDirectory, { recursive: true });
  const lock = join(config.stateDirectory, 'lock');
  try { await fs.mkdir(lock); }
  catch (error) { if (error.code === 'EEXIST') throw new Error(`Another sync is running. If it stopped unexpectedly, remove ${lock} after checking no sync is running.`); throw error; }
  try {
    const statePath = join(config.stateDirectory, 'state.json');
    if (mode === 'init') {
      try { await fs.access(statePath); throw new Error('Already initialized. Existing baselines were kept.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const projects = {};
      for (const project of config.projects) projects[project.id] = { path: project.path, branch: project.branch || null, files: await snapshot(project) };
      await writeAtomic(statePath, JSON.stringify({ version: 1, projects }, null, 2) + '\n');
      log('Initialized all shops. Existing differences and uncommitted edits were kept. Future shared edits can now be synchronized.');
      return { changes: 0, writes: 0 };
    }
    let state;
    try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') throw new Error('Run npm run sync:shops:init once before syncing.'); throw error; }
    if (state.version !== 1) throw new Error('Unsupported synchronization state.');
    for (const project of config.projects) {
      const saved = state.projects?.[project.id];
      if (!saved || saved.path !== project.path || saved.branch !== (project.branch || null)) throw new Error(`${project.id}: configuration differs from the saved baseline. Keep the original configuration or set up a new state directory.`);
      if (Object.keys(saved.files).some(path => !isSharedPath(path))) throw new Error('Baseline contains a private or unsafe path.');
    }
    const sourceNow = await snapshot(source);
    const sourceBefore = state.projects[source.id].files;
    const changed = [...new Set([...Object.keys(sourceNow), ...Object.keys(sourceBefore)])].sort().filter(path => !sharedEqual(path, decode(sourceBefore[path]), decode(sourceNow[path])));
    if (!changed.length) { log(`No new shared changes in ${source.id}. Shop settings and databases remain separate.`); return { changes: 0, writes: 0 }; }

    const writes = [];
    const conflicts = [];
    const next = structuredClone(state);
    for (const path of changed) {
      const base = decode(sourceBefore[path]);
      const incoming = decode(sourceNow[path]);
      for (const target of config.projects.filter(project => project.id !== source.id)) {
        const before = await safeRead(target.path, path);
        try {
          const after = await mergeChange(path, base, incoming, before);
          // Advance only the propagated change. Unrelated pending target edits
          // must remain pending, so a later sync from that shop still sees them.
          let baseline;
          try { baseline = await mergeChange(path, base, incoming, decode(state.projects[target.id].files[path])); }
          catch (error) {
            // A person may explicitly resolve an old variant by making this
            // target match the incoming file. That is safe to acknowledge;
            // otherwise keep the conflict rather than consume local edits.
            if (!sharedEqual(path, before, incoming)) throw error;
            baseline = after;
          }
          if (baseline === null) delete next.projects[target.id].files[path];
          else next.projects[target.id].files[path] = encode(baseline);
          if (!same(before, after)) writes.push({ target, path, before, after });
        } catch (error) { conflicts.push(`${target.id}: ${path} (${error.message})`); }
      }
      if (incoming === null) delete next.projects[source.id].files[path];
      else next.projects[source.id].files[path] = encode(incoming);
    }
    if (conflicts.length) throw new Error(`No files changed. Resolve these conflicts before syncing:\n${conflicts.join('\n')}`);
    log(`${source.id}: ${changed.length} shared file change(s); ${writes.length} target file update(s).`);
    for (const write of writes) log(`  ${write.target.id}: ${write.after === null ? 'delete' : write.before === null ? 'add' : 'update'} ${write.path}`);
    if (mode !== 'apply') { log('Preview only. Run npm run sync:shops -- --apply to synchronize.'); return { changes: changed.length, writes: writes.length }; }

    for (const path of changed) if (!same(await safeRead(source.path, path), decode(sourceNow[path]))) throw new Error(`Source changed during sync: ${path}. Retry.`);
    for (const write of writes) if (!same(await safeRead(write.target.path, write.path), write.before)) throw new Error(`Target changed during sync: ${write.target.id}/${write.path}. Retry.`);
    const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
    const backup = join(config.stateDirectory, 'backups', runId);
    await fs.mkdir(backup, { recursive: true });
    for (const write of writes) if (write.before !== null) {
      const path = join(backup, write.target.id, write.path);
      await fs.mkdir(dirname(path), { recursive: true });
      await fs.writeFile(path, write.before);
    }
    await fs.writeFile(join(backup, 'manifest.json'), JSON.stringify({ source: source.id, writes: writes.map(write => ({ project: write.target.id, path: write.path, before: hash(write.before), after: hash(write.after) })) }, null, 2) + '\n');
    const applied = [];
    try {
      for (const write of writes) {
        if (!same(await safeRead(write.target.path, write.path), write.before)) throw new Error(`File changed during sync: ${write.target.id}/${write.path}`);
        await put(write.target.path, write.path, write.after);
        applied.push(write);
      }
      await writeAtomic(statePath, JSON.stringify(next, null, 2) + '\n');
    } catch (error) {
      const recovery = [];
      for (const write of applied.reverse()) {
        try {
          if (!same(await safeRead(write.target.path, write.path), write.after)) throw new Error('edited during rollback');
          await put(write.target.path, write.path, write.before);
        } catch { recovery.push(`${write.target.id}/${write.path}`); }
      }
      throw new Error(`${error.message}. ${recovery.length ? `Manual recovery needed for ${recovery.join(', ')}. Backups: ${backup}` : 'Target changes were rolled back.'}`);
    }
    log(`Synchronized. Backups: ${backup}`);
    log('Review and test each repository, then commit/push it through your usual workflow. No live data or deployments were changed.');
    return { changes: changed.length, writes: writes.length, backup };
  } finally { await fs.rm(lock, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Shared code sync: --init (once), --apply (copy changes), or no flag (preview). Optional: --config <path>. Run from the shop whose code you changed.');
  } else {
    try {
      let configPath;
      const flags = [];
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--config' && args[i + 1]) configPath = args[++i];
        else if (['--init', '--apply', '--check'].includes(args[i])) flags.push(args[i]);
        else throw new Error(`Unknown argument: ${args[i]}`);
      }
      if (flags.length > 1) throw new Error('Use one of --init, --apply, or --check.');
      await syncShops({ configPath, mode: flags[0] === '--init' ? 'init' : flags[0] === '--apply' ? 'apply' : 'preview' });
    } catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
