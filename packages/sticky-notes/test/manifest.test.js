/**
 * Packaging and display-metadata checks: the local bundle can be installed as
 * a linked directory, so every declared resource must exist in the package.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

test('the manifest declares a local DSH bundle with Host, client, locale, and icon resources', () => {
  assert.equal(manifest.name, 'dsh-plugin-sticky-notes');
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.private, true);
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
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'lib/*.js', 'icon.svg', 'README.md']) {
    assert.ok(manifest.files.includes(required), `files is missing ${required}`);
  }

  for (const relative of [
    'index.js', 'client.js', 'lib/store.js', 'cordis.patch.yml',
    'locale/zh.json', 'locale/en.json', 'icon.svg', 'README.md',
  ]) {
    assert.equal(existsSync(join(ROOT, relative)), true, `${relative} must exist`);
  }
});

test('the patch inserts one uniquely named row pointing at this package', () => {
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /^- insert:\s*$/m);
  assert.match(patch, /^\s+- id: sticky-notes\s*$/m);
  assert.match(patch, /^\s+name: ['"]dsh-plugin-sticky-notes['"]\s*$/m);
});

test('Chinese and English metadata are plain, complete, and describe the real entry points', () => {
  for (const [file, title, label] of [
    ['zh.json', '随手便签', '便签'],
    ['en.json', 'Sticky notes', 'Notes'],
  ]) {
    const locale = JSON.parse(readFileSync(join(ROOT, 'locale', file), 'utf8'));
    assert.equal(locale.meta.title, title);
    assert.equal(typeof locale.meta.description, 'string');
    assert.ok(locale.meta.description.includes(label), `${file} names the launcher`);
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
});
