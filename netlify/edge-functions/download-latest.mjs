// =============================================================
// netlify/edge-functions/download-latest.mjs
//
// /download and /download/android always offer the newest published Android APK. See ./lib/download-latest.mjs.
//
// Kill switch: set the Netlify environment variable DOWNLOAD_ALWAYS_LATEST=false and both addresses go back to
// the approved release baked in at build time (downloads/android-release.json).
// =============================================================
import { handleDownload, isAlwaysLatestEnabled } from './lib/download-latest.mjs';

export default async function downloadLatest(request, context) {
  return handleDownload(request, context, {
    enabled: isAlwaysLatestEnabled(Netlify.env.get('DOWNLOAD_ALWAYS_LATEST'))
  });
}

export const config = {
  path: ['/download', '/download/', '/download/android'],
  // If this function ever throws, serve the static page and redirect instead of an error page.
  onError: 'bypass'
};
