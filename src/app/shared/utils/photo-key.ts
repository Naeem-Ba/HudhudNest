/**
 * Identifies one listing photo across its delivered sizes: the provider id after the version segment
 * (".../v1766000000/<folder>/<id>.jpg"), without extension or query. The same photo can arrive as a card-size and a
 * page-size URL, and two such URLs must never be listed as two photos. Anything without that shape is its own key.
 */
export function photoKey(url: string | null | undefined): string {
  if (!url) {
    return '';
  }

  const match = /\/v\d{6,}\/(.+?)(?:\.[A-Za-z0-9]{2,5})?(?:[?#].*)?$/.exec(url);
  return match?.[1] ?? url;
}
