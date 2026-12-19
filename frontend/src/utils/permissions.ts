/**
 * Permission check shared by hooks, route guards and the sidebar.
 * Supports the global `*` wildcard and per-module wildcards such as `orders.*`.
 */
export function hasPermission(permissions: readonly string[], slug: string): boolean {
  if (!slug) return true
  if (permissions.includes('*') || permissions.includes(slug)) return true
  const dot = slug.indexOf('.')
  if (dot > 0 && permissions.includes(`${slug.slice(0, dot)}.*`)) return true
  return false
}
