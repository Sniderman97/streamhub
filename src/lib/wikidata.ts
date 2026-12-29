import { cached, DAY } from './cache';
import { EXTERNAL_ID_PROPS, type ExternalIds } from './services';

/**
 * Wikidata records each streaming service's own id for a title (e.g. the Netflix id).
 * TMDB tells us a title's Wikidata id; from there we can build a link straight to the
 * title's page on the service. Free, no key, CORS-enabled.
 */

interface Claim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: unknown } };
}

interface EntityResponse {
  entities?: Record<string, { claims?: Record<string, Claim[]> }>;
}

/** Pull the ids we care about out of an entity's claims. Exported for tests. */
export function extractIds(claims: Record<string, Claim[]> | undefined): ExternalIds {
  const ids: ExternalIds = {};
  if (!claims) return ids;
  for (const prop of EXTERNAL_ID_PROPS) {
    const usable = (claims[prop] ?? []).filter((c) => c.rank !== 'deprecated');
    const best = usable.find((c) => c.rank === 'preferred') ?? usable[0];
    const value = best?.mainsnak?.datavalue?.value;
    if (typeof value === 'string' && value) ids[prop] = value;
  }
  return ids;
}

export function externalIds(wikidataId: string): Promise<ExternalIds> {
  return cached(`wikidata.${wikidataId}`, 7 * DAY, async () => {
    const url = new URL('https://www.wikidata.org/w/api.php');
    url.search = new URLSearchParams({
      action: 'wbgetentities',
      ids: wikidataId,
      props: 'claims',
      format: 'json',
      origin: '*',
    }).toString();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Wikidata request failed (${res.status}).`);
    const data = (await res.json()) as EntityResponse;
    return extractIds(data.entities?.[wikidataId]?.claims);
  });
}
