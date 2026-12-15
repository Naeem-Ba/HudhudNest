import { isKnownCrawlerUserAgent } from './crawler-user-agents';

describe('isKnownCrawlerUserAgent', () => {
  it('recognises search-engine and link-preview crawlers', () => {
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBeTrue();
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)')).toBeTrue();
    expect(isKnownCrawlerUserAgent('WhatsApp/2.23.20 A')).toBeTrue();
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; Google-InspectionTool/1.0)')).toBeTrue();
  });

  it('does not match ordinary browsers or the native app', () => {
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36')).toBeFalse();
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (Linux; Android 13; SM-A715F) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36')).toBeFalse();
    expect(isKnownCrawlerUserAgent('')).toBeFalse();
    expect(isKnownCrawlerUserAgent(null)).toBeFalse();
    expect(isKnownCrawlerUserAgent(undefined)).toBeFalse();
  });
});
