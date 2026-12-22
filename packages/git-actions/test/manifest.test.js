import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(packageRoot, relativePath), 'utf8'));
}

test('bundle manifest exports runtime, client, locales, and icon with display metadata', async () => {
  const pkg = await readJson('package.json');
  assert.equal(pkg.name, 'dsh-plugin-git-actions');
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.equal(pkg.dsh.client.immediately, true);
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-conversation',
  ]);
  assert.deepEqual(pkg.exports, {
    '.': './index.js',
    './client': './client.js',
    './package.json': './package.json',
    './icon': './icon.svg',
    './locale/*.json': './locale/*.json',
  });
  assert.equal(pkg.icon, './icon.svg');
  assert.match(pkg.description, /顶部右侧/u);
  assert.match(pkg.description, /会话面板下方/u);
  assert.match(pkg.description, /分批\/一批/u);
  assert.match(pkg.description, /不写入会话记录/u);

  for (const required of ['index.js', 'lib/host.js', 'lib/git.js', 'lib/prompt.js', 'lib/errors.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json', 'README.md', 'LICENSE']) {
    const info = await stat(path.join(packageRoot, required));
    assert.equal(info.isFile(), true, `${required} exists`);
  }
  for (const entry of pkg.files) {
    if (entry.includes('*')) continue;
    await stat(path.join(packageRoot, entry));
  }
});

test('patch inserts one git-actions row whose package name matches the manifest', async () => {
  const pkg = await readJson('package.json');
  const patch = await readFile(path.join(packageRoot, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /^- insert:/mu);
  assert.match(patch, /^\s+- id: git-actions$/mu);
  assert.match(patch, new RegExp(`^\\s+name: '${pkg.name}'$`, 'mu'));
});

test('locales provide localized title and description without a detail image', async () => {
  const zh = await readJson('locale/zh.json');
  const en = await readJson('locale/en.json');
  assert.equal(zh.meta.title, 'Git 提交与上传面板');
  assert.match(zh.meta.description, /顶部右侧/u);
  assert.match(zh.meta.description, /会话面板下方/u);
  assert.match(zh.meta.description, /提交\/上传、分批\/一批、中文\/英文/u);
  assert.match(zh.meta.description, /不写入会话记录/u);
  assert.match(zh.meta.description, /不强制/u);
  assert.equal(en.meta.title, 'Git commit & upload panel');
  assert.match(en.meta.description, /top right/u);
  assert.match(en.meta.description, /independent floating panel below the Session panel/u);
  assert.match(en.meta.description, /Commit\/Upload, Batch\/Single, Chinese\/English/u);
  assert.match(en.meta.description, /never writes to the session log/u);
  assert.match(en.meta.description, /never force-pushes/u);
  assert.equal('detail' in zh.meta, false);
  assert.equal('detail' in en.meta, false);
});

test('icon is a self-contained, transparent 36px SVG within the size limit', async () => {
  const iconPath = path.join(packageRoot, 'icon.svg');
  const svg = await readFile(iconPath, 'utf8');
  const info = await stat(iconPath);
  assert.ok(info.size < 256 * 1024);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*width="36" height="36" viewBox="0 0 36 36"/u);
  assert.match(svg, /linearGradient id="dga-arrow-gradient"/u);
  assert.doesNotMatch(svg, /<(?:script|style|image|foreignObject|text)\b/iu);
  assert.doesNotMatch(svg, /\son\w+=/iu);
  assert.doesNotMatch(svg, /<rect\b/iu, 'artwork is transparent rather than a tile');
  assert.doesNotMatch(svg, /url\((?!#dga-arrow-gradient\))/u);
});
