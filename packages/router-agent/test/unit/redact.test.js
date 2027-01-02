import assert from 'node:assert/strict';
import test from 'node:test';
import { redactBrief, redactSecrets } from '../../src/host/util/redact.js';

test('redactSecrets masks provider keys, bearer tokens and key-value secrets', () => {
  const text = [
    'key sk-abcdef1234567890XYZ',
    'Authorization: Bearer abc.def-123_456',
    'api_key = "super-secret-value"',
    'password: hunter2hunter2',
    'nothing to see here',
  ].join('\n');
  const out = redactSecrets(text);
  assert.doesNotMatch(out, /sk-abcdef/);
  assert.match(out, /sk-\*\*\*/);
  assert.doesNotMatch(out, /abc\.def-123/);
  assert.match(out, /Bearer \*\*\*/);
  assert.doesNotMatch(out, /super-secret-value/);
  assert.match(out, /api_key = \*\*\*/);
  assert.doesNotMatch(out, /hunter2hunter2/);
  assert.match(out, /nothing to see here/);
});

test('redactSecrets is safe for empty and non-string input', () => {
  assert.equal(redactSecrets(''), '');
  assert.equal(redactSecrets(null), '');
  assert.equal(redactSecrets(42), '');
});

test('redactSecrets masks quoted JSON/YAML and env secret pairs across key names', () => {
  const text = [
    '{"api_key": "json-secret-value", "max_tokens": 4096, "input_tokens": 1200, "output_tokens": 99}',
    "password: 'correct horse battery staple'",
    'client_secret: yaml-secret-value',
    'GITHUB_TOKEN=ghp_1234567890abcdefghijklmnop',
    'NPM_TOKEN=npm_abcdefghijklmnop',
    'MY_SECRET=plain-secret-value',
    'access_token: access-value',
    'refresh_token: refresh-value',
    'auth_token: auth-value',
    'passwd: passwd-value',
    'credential: credential-value',
    'private_key: private-value',
    'AWS_SECRET_ACCESS_KEY=aws-secret-value',
  ].join('\n');
  const out = redactSecrets(text);
  for (const secret of [
    'json-secret-value',
    'correct horse battery staple',
    'yaml-secret-value',
    'ghp_1234567890abcdefghijklmnop',
    'npm_abcdefghijklmnop',
    'plain-secret-value',
    'access-value',
    'refresh-value',
    'auth-value',
    'passwd-value',
    'credential-value',
    'private-value',
    'aws-secret-value',
  ]) {
    assert.ok(!out.includes(secret), `${secret} must be masked`);
  }
  assert.match(out, /"api_key": \*\*\*/);
  assert.match(out, /"max_tokens": 4096/);
  assert.match(out, /"input_tokens": 1200/);
  assert.match(out, /"output_tokens": 99/);
  assert.match(out, /password: \*\*\*/);
  assert.match(out, /GITHUB_TOKEN=\*\*\*/);
  assert.match(out, /NPM_TOKEN=\*\*\*/);
  assert.match(out, /AWS_SECRET_ACCESS_KEY=\*\*\*/);
  // A quoted value with spaces must not bleed into the next field.
  assert.match(out, /password: \*\*\*\nclient_secret: \*\*\*/);
  assert.match(out, /client_secret: \*\*\*\nGITHUB_TOKEN=/);
  // Redaction is stable when applied again.
  assert.equal(redactSecrets(out), out);
});

test('redactSecrets preserves token counters and ordinary token prose', () => {
  const text = [
    'max_tokens: 4096',
    'input_tokens=1200',
    'output_tokens: 50',
    'total_tokens: 3000',
    'maxToken: 512',
    'max_tokens_allowed: 1',
    'tokens_used: 3',
    'token_limit: 100',
    'secret_count: 2',
    'basic authentication is fine',
    'Bearer of good news',
  ].join('\n');
  assert.equal(redactSecrets(text), text);
});

test('redactSecrets masks GitHub/Slack/AWS/Google tokens, Basic auth, JWTs and PEM blocks', () => {
  const slackToken = ['xoxb', '1234567890', 'abcdefghijklmnop'].join('-');
  const text = [
    'classic ghp_1234567890abcdefghijklmnop',
    'fine github_pat_11ABCDEFG_abcdefghijklmnopqrstuvwxyz',
    `slack ${slackToken}`,
    'aws AKIAIOSFODNN7EXAMPLE',
    'aws-temp ASIAABCDEFGHIJKLMNOP',
    'google AIzaSyA1234567890abcdefghijklmnopqrstu',
    'Authorization: Basic dXNlcjpwYXNz',
    'jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    '-----BEGIN RSA PRIVATE KEY-----',
    'MIIEpAIBAAKCAQEA1234567890abcdef',
    '-----END RSA PRIVATE KEY-----',
    'after the key',
  ].join('\n');
  const out = redactSecrets(text);
  for (const secret of [
    'ghp_1234567890abcdefghijklmnop',
    'github_pat_11ABCDEFG_abcdefghijklmnopqrstuvwxyz',
    slackToken,
    'AKIAIOSFODNN7EXAMPLE',
    'ASIAABCDEFGHIJKLMNOP',
    'AIzaSyA1234567890abcdefghijklmnopqrstu',
    'dXNlcjpwYXNz',
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    'MIIEpAIBAAKCAQEA1234567890abcdef',
  ]) {
    assert.ok(!out.includes(secret), `${secret} must be masked`);
  }
  assert.match(out, /classic \*\*\*/);
  assert.match(out, /slack \*\*\*/);
  assert.match(out, /Authorization: Basic \*\*\*/);
  assert.match(out, /after the key/);
  assert.doesNotMatch(out, /PRIVATE KEY/);
});

test('redactBrief redacts every derived text field', () => {
  const brief = redactBrief({
    sessionId: 's',
    title: 'sk-abcdef1234567890',
    nativeTitle: 'Bearer abcdefghijk',
    manual: { title: 'sk-abcdef1234567890', overview: 'sk-abcdef1234567890' },
    overview: 'token sk-abcdef1234567890',
    decisions: ['use Bearer abcdefghijk'],
    topics: ['sk-abcdef1234567890'],
    files: ['src/api_key=supersecret.ts'],
    boundaries: [{ turn: 1, atSeq: 2, messageId: 'm', label: 'sk-abcdef1234567890' }],
  });
  assert.doesNotMatch(brief.title, /sk-abcdef/);
  assert.doesNotMatch(brief.nativeTitle, /abcdefghijk/);
  assert.doesNotMatch(brief.manual.title, /sk-abcdef/);
  assert.doesNotMatch(brief.manual.overview, /sk-abcdef/);
  assert.doesNotMatch(brief.overview, /sk-abcdef/);
  assert.doesNotMatch(brief.decisions[0], /abcdefghijk/);
  assert.doesNotMatch(brief.topics[0], /sk-abcdef/);
  assert.doesNotMatch(brief.files[0], /supersecret/);
  assert.doesNotMatch(brief.boundaries[0].label, /sk-abcdef/);
  assert.equal(brief.boundaries[0].atSeq, 2);
  assert.equal(brief.boundaries[0].messageId, 'm');
});
