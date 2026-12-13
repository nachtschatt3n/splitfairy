import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('scans the container exercised by smoke tests before recording a digest or publishing a Flux tag', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  const gate = workflow.slice(workflow.indexOf('docker stop -t'), workflow.indexOf('Record the digest'));
  expect(gate).toContain("docker inspect --format '{{.Image}}' splitfairy");
  expect(gate).toContain('sha256sum --check');
  expect(gate).toContain(
    'image --image-src docker --scanners vuln --severity HIGH,CRITICAL --exit-code 1 "$tested"',
  );
  expect(gate).not.toContain('continue-on-error');
  expect(workflow).toMatch(/publish-test:\s+needs: \[verify, image\]/);
});
