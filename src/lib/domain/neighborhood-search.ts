import type { Neighborhood } from "@/types/database";

/**
 * Normalizes text for accent- and case-insensitive search matching.
 */
export function normalizeNeighborhoodSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function compareByNamePtBr(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
}

/**
 * Filters and sorts neighborhoods using accent-/case-insensitive matching.
 * Prefix matches are ranked strictly before substring-middle matches.
 * An empty query returns the complete alphabetically sorted list.
 */
export function filterNeighborhoods<
  T extends Pick<Neighborhood, "id" | "name">,
>(neighborhoods: readonly T[], query: string): T[] {
  const normalizedQuery = normalizeNeighborhoodSearchText(query);

  if (!normalizedQuery) {
    return [...neighborhoods].sort(compareByNamePtBr);
  }

  const startsWithMatches: T[] = [];
  const containsMatches: T[] = [];

  for (const item of neighborhoods) {
    const normalizedName = normalizeNeighborhoodSearchText(item.name);
    if (normalizedName.startsWith(normalizedQuery)) {
      startsWithMatches.push(item);
    } else if (normalizedName.includes(normalizedQuery)) {
      containsMatches.push(item);
    }
  }

  startsWithMatches.sort(compareByNamePtBr);
  containsMatches.sort(compareByNamePtBr);

  return [...startsWithMatches, ...containsMatches];
}
