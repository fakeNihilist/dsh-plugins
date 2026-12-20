import assert from 'node:assert/strict';
import test from 'node:test';
import { probeBlockers, probeHost } from '../../src/host/probe.js';

function makeCtx(overrides = {}) {
  const services = {
    connection: { fetch: { register() {} } },
    sessionProjections: { getProjections() {} },
    compaction: { compactNow() {} },
    commands: { execute() {} },
    permissionPresets: { catalog() {}, set() {} },
    llm: { stream() {} },
    modelController: { catalog() {} },
    tools: { register() {}, restrict() {}, guard() {} },
    systemPrompt: { section() {} },
    sessionTitle: { rename() {} },
    workspaceRegistry: { list() {} },
    ...overrides,
  };
  return {
    get: (name) => services[name],
    sessionController: {
      list() {},
      create() {},
      fork() {},
      prompt() {},
      projections() {},
      selectModel() {},
      rename() {},
      resolveAgent() {},
    },
    sessionQuery: {
      listSessions() {},
      filterSessions() {},
      readSession() {},
      observeSession() {},
    },
    sessions: { get() {}, list() {} },
    agents: { get() {}, create() {}, resume() {} },
  };
}

test('probe reports the 0.3.0-rc.3 model catalog and drops removed keys', () => {
  const probe = probeHost(makeCtx());
  assert.equal(probe.models.catalog, true);
  assert.equal(probe.sessionController.resolveAgent, true);
  assert.equal(probe.sessionController.modelCatalog, undefined, 'sessionController.modelCatalog is gone');
  assert.equal(probe.sessionQuery.inspectSession, undefined, 'sessionQuery.inspectSession is gone');
  assert.equal(probe.agents.resolveAgent, undefined, 'resolveAgent lives on sessionController');
  assert.equal(probe.projections, true);
  assert.equal(probe.tools, true);
  assert.equal(probe.toolGuard, true);
  assert.equal(probe.fileUploads, false, 'older Hosts without upload services report false');
  assert.deepEqual(probeBlockers(probe), []);
});

test('a missing modelController or legacy projections snapshot degrades cleanly', () => {
  const ctx = makeCtx({ modelController: undefined, sessionProjections: { snapshot() {} } });
  const probe = probeHost(ctx);
  assert.equal(probe.models.catalog, false);
  assert.equal(probe.projections, true, 'deprecated snapshot still satisfies the probe');
  assert.deepEqual(probeBlockers(probe), [], 'model routing still works without a model catalog');
});
test('probe enables attachments only with fileUploads.upload and an attachment store', () => {
  const enabled = probeHost(makeCtx({
    fileUploads: { upload() {} },
    attachments: { admitEncodedFile() {} },
  }));
  assert.equal(enabled.fileUploads, true);
  const noStore = probeHost(makeCtx({ fileUploads: { upload() {} } }));
  assert.equal(noStore.fileUploads, false);
  const noUpload = probeHost(makeCtx({ attachments: { admitEncodedFile() {} } }));
  assert.equal(noUpload.fileUploads, false);
});