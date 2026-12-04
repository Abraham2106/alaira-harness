/** Read a value using an RFC 6901 JSON Pointer; malformed or missing paths return undefined. */
export function readPointer(value: unknown, pointer: string): unknown {
  if (pointer === '') return value
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) return undefined

  let current = value
  for (const encodedToken of pointer.slice(1).split('/')) {
    const token = decodeToken(encodedToken)
    if (token === undefined || current === null || typeof current !== 'object') return undefined

    if (Array.isArray(current)) {
      if (!/^(0|[1-9][0-9]*)$/.test(token)) return undefined
      const index = Number(token)
      if (!Number.isSafeInteger(index) || index >= current.length || !Object.hasOwn(current, index)) return undefined
      current = current[index]
      continue
    }

    if (!Object.hasOwn(current, token)) return undefined
    current = (current as Record<string, unknown>)[token]
  }
  return current
}

function decodeToken(token: string): string | undefined {
  let decoded = ''
  for (let index = 0; index < token.length; index++) {
    const character = token[index]
    if (character !== '~') {
      decoded += character
      continue
    }
    const escape = token[index + 1]
    if (escape === '0') decoded += '~'
    else if (escape === '1') decoded += '/'
    else return undefined
    index++
  }
  return decoded
}
