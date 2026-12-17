// Pins the "approved ref" guard of the android-release job in .github/workflows/frontend-ci.yml: a publishing Android build
// (android-latest, Google Play, public releases repo) may run only from a version tag or from main; a branch may only produce
// the private test build. The guard's own shell script is extracted from the workflow and run for each situation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflow = readFileSync(join(root, '.github', 'workflows', 'frontend-ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const lines = workflow.split('\n');

function stepScript(name) {
  const at = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(at >= 0, `step "${name}" exists`);
  const runAt = lines.findIndex((l, i) => i > at && l.trim() === 'run: |');
  const indent = lines[runAt].length - lines[runAt].trimStart().length + 2;
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() !== '' && line.length - line.trimStart().length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n') + '\n';
}

const GUARD = stepScript('Require an approved ref for a publishing build');
const run = (env) => spawnSync('bash', ['-c', GUARD], { encoding: 'utf8', env: { PATH: process.env.PATH, TEST_BUILD: 'false', ...env } });

test('a version tag push may publish', () => {
  assert.equal(run({ EVENT_NAME: 'push', REF: 'refs/tags/v1.4.6', REF_TYPE: 'tag' }).status, 0);
});

test('a manual run on main may publish', () => {
  assert.equal(run({ EVENT_NAME: 'workflow_dispatch', REF: 'refs/heads/main', REF_TYPE: 'branch' }).status, 0);
});

test('a manual run on any other branch cannot publish', () => {
  for (const ref of ['refs/heads/claude/feature', 'refs/heads/release', 'refs/heads/main-copy', 'refs/heads/develop']) {
    const out = run({ EVENT_NAME: 'workflow_dispatch', REF: ref, REF_TYPE: 'branch' });
    assert.equal(out.status, 1, ref);
    assert.match(out.stdout, /android_test_build=true/);
  }
});

test('a push to a branch, a pull request or a schedule cannot publish', () => {
  for (const [event, ref] of [['push', 'refs/heads/main'], ['pull_request', 'refs/pull/9/merge'], ['schedule', 'refs/heads/main']]) {
    assert.equal(run({ EVENT_NAME: event, REF: ref, REF_TYPE: 'branch' }).status, 1, `${event} ${ref}`);
  }
});

test('a private test build is allowed from any branch because it publishes nothing', () => {
  const out = run({ EVENT_NAME: 'workflow_dispatch', REF: 'refs/heads/claude/feature', REF_TYPE: 'branch', TEST_BUILD: 'true' });
  assert.equal(out.status, 0);
  for (const step of ['Publish signed AAB as a release asset', 'Upload AAB to Google Play']) {
    const at = lines.findIndex((l) => l.includes(`name: ${step}`));
    assert.ok(at >= 0, `step "${step}" exists`);
    const block = lines.slice(at, at + 6).join('\n');
    assert.match(block, /!inputs\.android_test_build/, `${step} must be skipped for a test build`);
  }
});

test('the guard is the first step of the job and runs before signing secrets are read or anything is published', () => {
  const jobAt = workflow.indexOf('  android-release:');
  const guardAt = workflow.indexOf('name: Require an approved ref for a publishing build', jobAt);
  assert.ok(guardAt > jobAt);
  for (const later of ['name: Checkout repository', 'name: Validate signing secrets', 'Publish signed AAB as a release asset']) {
    assert.ok(workflow.indexOf(later, jobAt) > guardAt, `${later} must come after the guard`);
  }
});
