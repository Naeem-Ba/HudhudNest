// Known crawlers (search engines and link-preview bots). Used only to pick the SITE'S DEFAULT language when
// a request carries no language signal at all (SEO audit 2026-12-15, S-01).
//
// Why it exists: for a visitor with no stored language and no ?lang, the app asks /geo for the country and
// falls back to the device language. Googlebot crawls from the US with an English device language, so every
// URL used to be rendered and indexed in English although the content and the product are Arabic-first.
//
// The list mirrors netlify/edge-functions/lib/social-crawler.mjs (the single source for the edge function).
// A parity test (netlify/edge-functions/lib/crawler-user-agents-parity.test.mjs) fails when the two drift.

export const SEARCH_ENGINE_CRAWLER_SIGNATURES: readonly string[] = [
  'googlebot',
  'google-inspectiontool',
  'adsbot-google',
  'bingbot',
  'bingpreview',
  'yandexbot',
  'duckduckbot',
  'baiduspider',
  'slurp'
];

export const SOCIAL_CRAWLER_SIGNATURES: readonly string[] = [
  'facebookexternalhit',
  'facebookcatalog',
  'whatsapp',
  'telegrambot',
  'twitterbot',
  'linkedinbot',
  'slackbot',
  'discordbot',
  'pinterest',
  'skypeuripreview',
  'redditbot',
  'vkshare',
  'applebot',
  'embedly',
  'quora link preview',
  'outbrain',
  'nuzzel',
  'flipboard',
  'w3c_validator',
  'viber',
  'snapchat',
  'cardyb',
  'mastodon'
];

/** True when the User-Agent belongs to a known search-engine or link-preview crawler. */
export function isKnownCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  const normalized = (userAgent ?? '').toLowerCase();
  if (!normalized) {
    return false;
  }

  return [...SEARCH_ENGINE_CRAWLER_SIGNATURES, ...SOCIAL_CRAWLER_SIGNATURES].some(signature =>
    normalized.includes(signature)
  );
}
