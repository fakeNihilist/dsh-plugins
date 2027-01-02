/**
 * Packaging and display-metadata checks: every declared resource exists and
 * the shipped client no longer registers the old floating overlay.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

test('the manifest declares a local DSH bundle with Host, client, locale, and icon resources', () => {
  assert.equal(manifest.name, 'dsh-plugin-sticky-wall');
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.private, true);
  assert.equal(manifest.version, '0.1.0');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.deepEqual(manifest.dsh.client.inject, ['@deepseek-ai/dsh-client-locale']);
  assert.equal(manifest.dependencies, undefined, 'no runtime download is needed');

  assert.equal(manifest.exports['.'] !== undefined, true);
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.exports['./package.json'], './package.json');
  assert.equal(manifest.exports['./icon'], './icon.svg');
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json');
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'lib/*.js', 'icon.svg', 'docs/*.png', 'README.md']) {
    assert.ok(manifest.files.includes(required), `files is missing ${required}`);
  }

  for (const relative of [
    'index.js', 'client.js', 'lib/store.js', 'cordis.patch.yml',
    'locale/zh.json', 'locale/en.json', 'icon.svg', 'docs/wall.png', 'README.md',
  ]) {
    assert.equal(existsSync(join(ROOT, relative)), true, `${relative} must exist`);
  }
  assert.match(manifest.description, /4×4/);
  assert.match(manifest.description, /2×2/);
  assert.equal(/[<>]/.test(manifest.description), false, 'manifest description is plain text');
});

test('the patch inserts one uniquely named row pointing at this package', () => {
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /^- insert:\s*$/m);
  assert.match(patch, /^\s+- id: sticky-wall\s*$/m);
  assert.match(patch, /^\s+name: ['"]dsh-plugin-sticky-wall['"]\s*$/m);
});

test('the browser artifact registers only the wall main panel and its sidebar entry', () => {
  const source = readFileSync(join(ROOT, 'client.js'), 'utf8');
  assert.equal(source.includes('id: "dsh-plugin-sticky-wall"'), true);
  assert.equal(source.includes('"/api/sticky-wall"'), true);
  assert.equal(source.includes('ctx.slots.inject("shell.overlay"'), false);
  assert.equal(source.includes('ctx.slots.inject("main"'), true);
  assert.equal(source.includes('ctx.slots.inject("sidebar.panellist"'), true);
  assert.equal(/\bdsw-(?!alias-)/.test(source), false, 'component classes and local variables use the stw- prefix');
  assert.match(source, /grid-template-columns:repeat\(4/);
  assert.match(source, /GRID_COLUMNS = 4/);
  assert.match(source, /GRID_ROWS = 4/);
  assert.match(source, /MAX_TILT = 6/);
});

test('Chinese and English metadata are plain, complete, and describe the wall', () => {
  for (const [file, title, label] of [
    ['zh.json', '便签墙', '便签墙'],
    ['en.json', 'Sticky wall', 'Sticky wall'],
  ]) {
    const locale = JSON.parse(readFileSync(join(ROOT, 'locale', file), 'utf8'));
    assert.equal(locale.meta.title, title);
    assert.equal(typeof locale.meta.description, 'string');
    assert.ok(locale.meta.description.includes(label), `${file} names its sidebar entry`);
    assert.ok(locale.meta.description.includes('4×4'), `${file} names the wall shape`);
    assert.ok(locale.meta.description.includes('2×2'), `${file} explains the size limit`);
    assert.ok(locale.meta.description.length > 80, `${file} explains use and limits`);
    assert.equal(/[<>]/.test(locale.meta.description), false, 'metadata is plain text, not markup');
    assert.equal(locale.meta.detail, undefined, 'this bundle ships no separate detail preview');
  }
});

test('the icon is an original, self-contained SVG within the icon size limit', () => {
  const path = join(ROOT, 'icon.svg');
  const svg = readFileSync(path, 'utf8');
  assert.ok(statSync(path).size <= 256 * 1024);
  assert.match(svg, /^<svg\s[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="36"\s+height="36"\s+viewBox="0 0 36 36"/);
  assert.equal(/<script|<style|<image|<foreignObject|<text\b|on[a-z]+\s*=|href=["']https?:/i.test(svg), false);
  assert.equal(/\bstyle=/.test(svg), false);
  assert.equal((svg.match(/<rect\b/g) ?? []).length, 4, 'four small notes make up the wall');
});

test('the README documents the grid, interactions, limits, and legacy migration', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /4×4/);
  assert.match(readme, /1×1/);
  assert.match(readme, /2×2/);
  assert.match(readme, /拖/);
  assert.match(readme, /倾角/);
  assert.match(readme, /storages\/sticky-wall\/wall\.json/);
  assert.match(readme, /wall\.json\.v1\.bak/);
});
