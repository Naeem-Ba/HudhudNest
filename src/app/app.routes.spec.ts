import { routes } from './app.routes';

/**
 * SEO batch 1: '/' must be the home page itself and '/home' only an alias that redirects to it. The server redirects
 * '/home' to '/' (public/_redirects); if the router redirected '/' back to '/home' the two would bounce on every
 * reload of '/home'.
 */
describe('app routes: home', () => {
  const children = routes.find(r => r.path === '' && r.children)?.children ?? [];

  it("serves the home page at '' and does not redirect '' anywhere", () => {
    const root = children.find(r => r.path === '');
    expect(root).toBeDefined();
    expect(root!.redirectTo).toBeUndefined();
    expect(root!.pathMatch).toBe('full');
    expect(root!.loadComponent).toBeDefined();
  });

  it("keeps '/home' working as a redirect to '/'", () => {
    const home = children.find(r => r.path === 'home');
    expect(home).toBeDefined();
    expect(home!.redirectTo).toBe('');
    expect(home!.pathMatch).toBe('full');
  });

  it('has exactly one route for the empty path, so the redirect cannot come back', () => {
    expect(children.filter(r => r.path === '').length).toBe(1);
  });
});
