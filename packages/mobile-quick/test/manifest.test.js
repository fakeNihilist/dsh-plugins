import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

test("package manifest declares an independent local Web bundle", () => {
  assert.equal(packageJson.name, "dsh-plugin-mobile-quick");
  assert.equal(packageJson.private, true);
  assert.equal(packageJson.type, "module");
  assert.deepEqual(Object.keys(packageJson.dependencies).sort(), ["qrcode"]);
  assert.deepEqual(Object.keys(packageJson.devDependencies ?? {}).sort(), ["selfsigned"]);
  assert.equal("dsh-mobile" in packageJson.dependencies, false);
  assert.equal(packageJson.peerDependencies, undefined);
  assert.equal(packageJson.scripts.test, 'node --test "test/*.test.js"');
  assert.deepEqual(packageJson.dsh.bundle, { patch: "./cordis.patch.yml" });
  assert.equal(packageJson.dsh.client.platform, "web");
  assert.equal(packageJson.dsh.client.immediately, true);
  assert.deepEqual(packageJson.dsh.client.inject, [
    "@deepseek-ai/dsh-client-locale",
    "@deepseek-ai/dsh-client-ui-sidebar",
  ]);
});

test("every exported runtime file exists and the patch inserts this package", () => {
  for (const [key, target] of Object.entries(packageJson.exports)) {
    assert.equal(typeof target, "string", key);
    if (key.includes("*")) {
      assert.equal(target, "./locale/*.json");
      for (const locale of ["zh", "en"]) {
        assert.equal(statSync(join(ROOT, target.replace("*", locale))).isFile(), true);
      }
    } else {
      assert.equal(statSync(join(ROOT, target)).isFile(), true, key);
    }
  }
  assert.equal(packageJson.icon, "./icon.svg");
  for (const file of ["index.js", "client.js", "lib/*.js", "cordis.patch.yml", "icon.svg", "README.md"]) {
    assert.equal(packageJson.files.includes(file), true, file);
  }
  const libFiles = readdirSync(join(ROOT, "lib")).filter((name) => name.endsWith(".js"));
  assert.equal(libFiles.length >= 6, true);
  assert.equal(packageJson.files.includes("locale/*.json"), true);
  const patch = readFileSync(join(ROOT, "cordis.patch.yml"), "utf8");
  assert.match(patch, /id:\s*mobile-quick\b/);
  assert.match(patch, /name:\s*['"]dsh-plugin-mobile-quick['"]/);
});

test("plugin metadata is localized and describes the delivered LAN-only behavior", () => {
  const zh = JSON.parse(readFileSync(join(ROOT, "locale", "zh.json"), "utf8"));
  const en = JSON.parse(readFileSync(join(ROOT, "locale", "en.json"), "utf8"));
  assert.deepEqual(Object.keys(zh.meta).sort(), Object.keys(en.meta).sort());
  for (const [locale, data] of [["zh", zh], ["en", en]]) {
    assert.equal(typeof data.meta.title, "string", locale);
    assert.equal(data.meta.title.length > 2, true, locale);
    assert.equal(typeof data.meta.description, "string", locale);
    assert.equal(data.meta.description.length > 30, true, locale);
  }
  assert.match(zh.meta.description, /局域网/u);
  assert.match(zh.meta.description, /不依赖|独立/u);
  assert.match(en.meta.description, /local network/iu);
  assert.match(en.meta.description, /without depending|independent/iu);
  assert.match(zh.meta.description, /不依赖 dsh-mobile/u);
  assert.match(en.meta.description, /without depending on dsh-mobile/u);
  assert.equal(/依赖已安装并启用 dsh-mobile|Requires dsh-mobile/u.test(JSON.stringify([zh, en])), false);
});

test("icon is a self-contained SVG under the icon size limit", () => {
  const bytes = readFileSync(join(ROOT, "icon.svg"));
  assert.equal(bytes.length <= 256 * 1024, true);
  const text = bytes.toString("utf8");
  assert.match(text, /^<svg\s[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/u);
  assert.match(text, /<\/svg>\s*$/u);
  assert.equal(/<script|<foreignObject|href=["']https?:/iu.test(text), false);
});
