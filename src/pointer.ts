// RFC 6901 JSON Pointer implementation.
//
// A JSON Pointer is a string of the form "/foo/bar/0". Each slash-separated
// segment names either an object member or an array index. The two special
// escape sequences are "~1" → "/" and "~0" → "~" (the order matters when
// unescaping — ~0 must come last to avoid double-decoding "~01"). The empty
// string "" refers to the whole document, and "/" refers to a single child
// whose key is the empty string.

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [k: string]: JsonValue };

export class PointerError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'PointerError';
  }
}

export function unescapeToken(token: string): string {
  // Per RFC 6901 §4: decode ~1 first, then ~0.
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

export function escapeToken(token: string): string {
  // Encode ~ first, then /, to produce the canonical ~0/~1 form.
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

export function parsePointer(pointer: string): string[] {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) {
    throw new PointerError(`JSON Pointer must start with '/' or be empty: ${pointer}`);
  }
  return pointer.slice(1).split('/').map(unescapeToken);
}

export function formatPointer(tokens: string[]): string {
  if (tokens.length === 0) return '';
  return '/' + tokens.map(escapeToken).join('/');
}

// Resolve a pointer against a document, returning the referenced value.
// Throws PointerError if any step fails (missing key, out-of-bounds index,
// traversing into a primitive).
export function resolvePointer(doc: JsonValue, pointer: string): JsonValue {
  const tokens = parsePointer(pointer);
  let current: JsonValue = doc;
  for (const token of tokens) {
    current = step(current, token, pointer);
  }
  return current;
}

function step(current: JsonValue, token: string, full: string): JsonValue {
  if (Array.isArray(current)) {
    const index = parseArrayIndex(token, current.length, false);
    return current[index]!;
  }
  if (current !== null && typeof current === 'object') {
    if (!Object.prototype.hasOwnProperty.call(current, token)) {
      throw new PointerError(`pointer ${full}: missing key '${token}'`);
    }
    return (current as Record<string, JsonValue>)[token]!;
  }
  throw new PointerError(`pointer ${full}: cannot descend into primitive at '${token}'`);
}

// Parse and validate an array index token. RFC 6901 permits "-" as a
// placeholder for "one past the end", but only for add operations — callers
// that should reject "-" pass allowDash=false.
export function parseArrayIndex(token: string, length: number, allowDash: boolean): number {
  if (token === '-') {
    if (!allowDash) {
      throw new PointerError(`'-' is only valid for add operations`);
    }
    return length;
  }
  if (!/^(0|[1-9][0-9]*)$/.test(token)) {
    throw new PointerError(`invalid array index '${token}'`);
  }
  const index = Number(token);
  if (index > length) {
    throw new PointerError(`array index ${index} out of bounds (length ${length})`);
  }
  return index;
}

// Navigate to the parent of the target referenced by `pointer`, returning
// the parent container and the final token. Used by add/remove/replace
// which all need to mutate the parent, not the target itself.
export function resolveParent(
  doc: JsonValue,
  pointer: string,
): { parent: JsonValue; token: string; tokens: string[] } {
  const tokens = parsePointer(pointer);
  if (tokens.length === 0) {
    throw new PointerError(`cannot take parent of root pointer`);
  }
  let current: JsonValue = doc;
  for (let i = 0; i < tokens.length - 1; i++) {
    current = step(current, tokens[i]!, pointer);
  }
  return { parent: current, token: tokens[tokens.length - 1]!, tokens };
}
