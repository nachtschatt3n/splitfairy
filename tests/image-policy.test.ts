import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('scans the container exercised by smoke tests before recording a digest or publishing a Flux tag', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  const gate = workflow.slice(workflow.indexOf('docker stop -t'), workflow.indexOf('Record the digest'));
  expect(gate).toContain("docker inspect --format '{{.Image}}' splitfairy");
  expect(gate).toContain('sha256sum --check');
  expect(gate).toContain(
    'image --image-src docker --scanners vuln --severity HIGH,CRITICAL --ignorefile "$GITHUB_WORKSPACE/.trivyignore.yaml" --show-suppressed --exit-code 1 "$tested"',
  );
  expect(gate).not.toContain('continue-on-error');
  expect(workflow).toMatch(/publish-test:\s+needs: \[verify, image\]/);
});

it('accepts one finding only, in one version of one package and until a date', () => {
  const lines = readFileSync('.trivyignore.yaml', 'utf8').split('\n').filter(line => !line.startsWith('#'));
  expect(lines.slice(0, 5)).toEqual([
    'vulnerabilities:',
    '  - id: CVE-2026-146838',
    '    purls:',
    '      - pkg:deb/debian/libc6@2.41-12%2Bdeb13u6',
    '    expired_at: 2027-01-31',
  ]);
  expect(lines.filter(line => /^\s*-|^\S/.test(line))).toHaveLength(3);
});
it('checks in the final image that the accepted finding cannot be reached', () => {
  const check = readFileSync('scripts/container/check-runtime.cjs', 'utf8');
  for (const path of ['/usr/lib/locale', '/usr/share/i18n', '/usr/share/locale']) expect(check).toContain(`'${path}'`);
  expect(check).toContain('LOCPATH');
  expect(readFileSync('Dockerfile', 'utf8')).toMatch(/AS runtime\n[\s\S]+"node", "check-runtime\.cjs"/);
});
