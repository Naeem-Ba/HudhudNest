/**
 * Minimal loader for the Cloudflare Turnstile widget. It is only used after the API answered 428 (suspicious
 * behaviour); a normal visitor never loads the script. The site key comes from the API response, so nothing about the
 * provider is configured in the app, and a deployment without Turnstile simply never reaches this code.
 */
interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window { turnstile?: TurnstileApi; }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile-missing')));
    script.onerror = () => { scriptPromise = null; reject(new Error('turnstile-load-failed')); };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface TurnstileHandle { remove(): void; }

/** Renders the widget into `container`; `onToken` receives the token, `onFail` any load or widget error. */
export async function renderTurnstile(
  container: HTMLElement, siteKey: string, onToken: (token: string) => void, onFail: () => void
): Promise<TurnstileHandle | null> {
  try {
    const api = await loadScript();
    const id = api.render(container, {
      sitekey: siteKey,
      // The API refuses a token solved for any other action.
      action: 'public-lead',
      callback: (token: string) => onToken(token),
      'error-callback': () => onFail(),
      'expired-callback': () => onFail()
    });
    return { remove: () => api.remove(id) };
  } catch {
    onFail();
    return null;
  }
}
