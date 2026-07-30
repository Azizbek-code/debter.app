import Fuse from 'fuse.js';

interface Searchable {
  id: string;
  name: string;
}

export function fuzzySearchCustomers<T extends Searchable>(
  customers: T[],
  searchTerm: string,
  threshold: number = 0.4
): T[] {
  const fuse = new Fuse(customers, {
    keys: ['name'],
    threshold,
    includeScore: true,
    minMatchCharLength: 2,
  });

  return fuse.search(searchTerm).map((result) => result.item);
}

export function findBestMatch<T extends Searchable>(
  customers: T[],
  name: string
): { match: T | null; confidence: number } {
  const fuse = new Fuse(customers, {
    keys: ['name'],
    threshold: 0.4,
    includeScore: true,
  });

  const results = fuse.search(name);

  if (results.length === 0) {
    return { match: null, confidence: 0 };
  }

  const best = results[0];
  const confidence = 1 - (best.score || 1);

  return { match: best.item, confidence };
}
