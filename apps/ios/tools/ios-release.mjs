// After TestFlight makes a build available, refresh the local manifest for the next web deploy.
// No upload or App Store Connect changes. Do not infer availability from an archive or Xcode.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { read } from '../../../server/endpoints.js';

const url = process.env.BEETLE_IOS_URL || (await (await fetch(read({ env: process.env }).addresses.beetle.backend + '/api/get')).json()).ios;
if (!/^https:\/\/testflight\.apple\.com\/join\/[a-zA-Z0-9]+$/.test(url)) throw Error('Expected the public TestFlight join link in BEETLE_IOS_URL.');
const query = new URLSearchParams({
  'filter[app]': '6844712543', 'filter[expired]': 'false', sort: '-uploadedDate', limit: 200,
  include: 'preReleaseVersion,buildBetaDetail,betaGroups',
  'fields[builds]': 'version,expirationDate,minOsVersion,processingState,preReleaseVersion,buildBetaDetail,betaGroups',
  'fields[preReleaseVersions]': 'version,platform', 'fields[buildBetaDetails]': 'externalBuildState',
  'fields[betaGroups]': 'publicLinkEnabled,publicLink',
});
const script = fileURLToPath(new URL('asc.mjs', import.meta.url));
const response = execFileSync(process.execPath, [script, 'GET', '/v1/builds?' + query], { encoding: 'utf8', maxBuffer: 4_000_000 });
if (!response.startsWith('200\n')) throw Error('App Store Connect could not confirm the release.');
const { data, included } = JSON.parse(response.slice(4));
const attributes = (ref) => included.find((v) => v.type === ref?.type && v.id === ref.id)?.attributes || {};
const releases = [];
for (const { attributes: build, relationships: rel } of data) {
  if (build.processingState !== 'VALID' || !(Date.parse(build.expirationDate) > Date.now())) continue;
  const version = attributes(rel.preReleaseVersion.data);
  if (version.platform !== 'IOS' || attributes(rel.buildBetaDetail.data).externalBuildState !== 'IN_BETA_TESTING') continue;
  if (!rel.betaGroups.data.map(attributes).some((g) => g.publicLinkEnabled && g.publicLink === url)) continue;
  const code = Number(build.version);
  if (!Number.isSafeInteger(code) || code <= 0 || !/^\d+\.\d+\.\d+$/.test(version.version)) continue;
  releases.push({ url, versionName: version.version, versionCode: code, minOS: build.minOsVersion, expiresAt: build.expirationDate });
}
const latest = releases.sort((a, b) => b.versionName.localeCompare(a.versionName, 'en', { numeric: true }) || b.versionCode - a.versionCode)[0];
if (!latest) throw Error('No public build is available for this TestFlight link.');
const dir = new URL('../../../web/ios/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL('version.json', dir), JSON.stringify(latest, null, 2) + '\n');
console.log('Prepared web/ios/version.json for Beetle ' + latest.versionName + ' build ' + latest.versionCode);
