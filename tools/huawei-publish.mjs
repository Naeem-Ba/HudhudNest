// CLI for CI (see docs/HUAWEI-APPGALLERY-AR.md):
//   AGC_CLIENT_ID=… AGC_CLIENT_SECRET=… [HUAWEI_SUBMIT=true] node tools/huawei-publish.mjs <signed.apk>
// The app id comes from deep-links.config.json (stores.huawei.appId). Without HUAWEI_SUBMIT=true the package is
// only uploaded to the draft version, and the owner submits it from AppGallery Connect.

import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { apiAppId, publishToAppGallery } from './lib/huawei-publish.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apkPath = process.argv[2];
const { AGC_CLIENT_ID: clientId, AGC_CLIENT_SECRET: clientSecret, HUAWEI_SUBMIT } = process.env;

if (!apkPath || !clientId || !clientSecret) {
  console.error('Usage: AGC_CLIENT_ID and AGC_CLIENT_SECRET set, then: node tools/huawei-publish.mjs <signed.apk>');
  process.exit(2);
}

const config = JSON.parse(readFileSync(join(root, 'deep-links.config.json'), 'utf8'));

try {
  const { submitted } = await publishToAppGallery({
    clientId,
    clientSecret,
    appId: apiAppId(config.stores?.huawei?.appId),
    apk: readFileSync(apkPath),
    fileName: basename(apkPath),
    submit: HUAWEI_SUBMIT === 'true'
  });
  if (!submitted) console.log('Not submitted (HUAWEI_SUBMIT is not "true"): submit the draft in AppGallery Connect.');
} catch (error) {
  console.error(`::error::Huawei AppGallery: ${error.message}`);
  process.exit(1);
}
