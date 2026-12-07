const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

test('the Android association includes the Play signing certificate and wrapper fingerprints', () => {
  const playFingerprint = '3C:23:69:62:49:28:54:F6:53:EB:D6:DA:DB:1B:5D:4A:FA:40:14:EB:28:7E:65:00:20:F4:C0:4E:6D:24:ED:9F';
  const wrapper = readJson('android/twa-manifest.json');
  const statements = readJson('frontend/public/.well-known/assetlinks.json');
  const association = statements.find((item) => item.target?.namespace === 'android_app'
    && item.target?.package_name === wrapper.packageId
    && item.relation?.includes('delegate_permission/common.handle_all_urls'));
  assert.ok(association, 'Android app association is missing');
  assert.equal(wrapper.host, 'www.dukapilot.com');
  assert.ok(association.target.sha256_cert_fingerprints.includes(playFingerprint), 'Play signing certificate is missing');
  for (const { value } of wrapper.fingerprints) {
    assert.ok(association.target.sha256_cert_fingerprints.includes(value), `Wrapper certificate is missing: ${value}`);
  }
});
