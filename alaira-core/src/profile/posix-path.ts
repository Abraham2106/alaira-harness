/** Reject absolute paths, backslashes, and empty, dot, or parent segments — no filesystem access. */
export function assertRelativePosixPrefix(value: string, path: string): void {
  if (value.length < 1) throw new Error(`${path}: expected non-empty relative posix path`)
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) throw new Error(`${path}: absolute path is not allowed`)
  if (value.includes('\\')) throw new Error(`${path}: backslash is not allowed`)
  for (const segment of value.split('/')) {
    if (segment.length < 1) throw new Error(`${path}: empty path segment is not allowed`)
    if (segment === '.' || segment === '..') throw new Error(`${path}: segment "${segment}" is not allowed`)
  }
}

/** True when `path` equals the surface prefix or is a file beneath it (not a sibling prefix). */
export function pathWithinSurface(path: string, surface: string): boolean {
  return path === surface || (path.length > surface.length + 1 && path.startsWith(`${surface}/`))
}
