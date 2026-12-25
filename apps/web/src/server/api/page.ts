/** Newest first, a page at a time. The browser sends back the last id it has; ids are unique, so rows added meanwhile are neither skipped nor repeated. */
export const PAGE = 50;
export function pageArgs(query: URLSearchParams, size = PAGE) {
  const after = query.get('after');
  return { take: size + 1, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], ...(after ? { cursor: { id: after }, skip: 1 } : {}) };
}
export function paged<T extends { id: string }>(rows: T[], size = PAGE): { rows: T[]; next: string | null } {
  return { rows: rows.slice(0, size), next: rows.length > size ? rows[size - 1].id : null };
}
