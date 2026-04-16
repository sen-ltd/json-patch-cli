// RFC 6902 JSON Patch implementation.
//
// A patch is an array of operation objects, each with an "op" field that
// names one of six operations: add, remove, replace, move, copy, test.
// This module implements all six by hand on top of the RFC 6901 JSON
// Pointer helpers from ./pointer.ts. Every operation is applied against a
// deep clone of the input document so callers never observe partial state
// when a patch fails midway through.

import {
  type JsonValue,
  parseArrayIndex,
  parsePointer,
  PointerError,
  resolveParent,
  resolvePointer,
} from './pointer.js';

export type Operation =
  | { op: 'add'; path: string; value: JsonValue }
  | { op: 'remove'; path: string }
  | { op: 'replace'; path: string; value: JsonValue }
  | { op: 'move'; from: string; path: string }
  | { op: 'copy'; from: string; path: string }
  | { op: 'test'; path: string; value: JsonValue };

export class PatchError extends Error {
  constructor(msg: string, public readonly opIndex?: number) {
    super(msg);
    this.name = 'PatchError';
  }
}

// Deep clone a JSON value. structuredClone would work but pulling it in
// makes the implementation harder to reason about for the article — and it
// is not meaningfully faster for the small documents patch files touch.
export function clone<T extends JsonValue>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => clone(v)) as T;
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(value)) out[k] = clone(v);
  return out as T;
}

// RFC 6902 equality is defined as deep structural equality. Objects are
// compared without regard to key order (JSON objects are unordered), arrays
// are compared position-by-position, and primitives must be strictly equal.
export function jsonEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i]!, b[i]!)) return false;
    return true;
  }
  if (typeof a === 'object') {
    if (typeof b !== 'object' || Array.isArray(b)) return false;
    const ak = Object.keys(a);
    const bk = Object.keys(b as Record<string, JsonValue>);
    if (ak.length !== bk.length) return false;
    for (const k of ak) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!jsonEqual((a as Record<string, JsonValue>)[k]!, (b as Record<string, JsonValue>)[k]!))
        return false;
    }
    return true;
  }
  return false;
}

// Apply a patch to a document. The input `doc` is not mutated — we clone
// it up-front and apply every op to the clone, so a mid-patch failure
// leaves the caller's value untouched.
export function applyPatch(doc: JsonValue, patch: Operation[]): JsonValue {
  let current = clone(doc);
  for (let i = 0; i < patch.length; i++) {
    const op = patch[i]!;
    try {
      current = applyOne(current, op);
    } catch (e) {
      if (e instanceof PatchError || e instanceof PointerError) {
        throw new PatchError(`op ${i} (${op.op}): ${(e as Error).message}`, i);
      }
      throw e;
    }
  }
  return current;
}

function applyOne(doc: JsonValue, op: Operation): JsonValue {
  switch (op.op) {
    case 'add':
      return addOp(doc, op.path, clone(op.value));
    case 'remove':
      return removeOp(doc, op.path);
    case 'replace':
      return replaceOp(doc, op.path, clone(op.value));
    case 'move':
      return moveOp(doc, op.from, op.path);
    case 'copy':
      return copyOp(doc, op.from, op.path);
    case 'test':
      return testOp(doc, op.path, op.value);
    default: {
      const bad = (op as { op: string }).op;
      throw new PatchError(`unknown op '${bad}'`);
    }
  }
}

// add: insert the value at `path`. For arrays this splices; for objects it
// sets the key; for the root it replaces the whole document.
function addOp(doc: JsonValue, path: string, value: JsonValue): JsonValue {
  if (path === '') return value;
  const { parent, token } = resolveParent(doc, path);
  if (Array.isArray(parent)) {
    const idx = parseArrayIndex(token, parent.length, true);
    parent.splice(idx, 0, value);
  } else if (parent !== null && typeof parent === 'object') {
    (parent as Record<string, JsonValue>)[token] = value;
  } else {
    throw new PatchError(`add: parent is a primitive`);
  }
  return doc;
}

function removeOp(doc: JsonValue, path: string): JsonValue {
  if (path === '') {
    throw new PatchError(`remove: cannot remove root`);
  }
  const { parent, token } = resolveParent(doc, path);
  if (Array.isArray(parent)) {
    const idx = parseArrayIndex(token, parent.length - 1, false);
    parent.splice(idx, 1);
  } else if (parent !== null && typeof parent === 'object') {
    if (!Object.prototype.hasOwnProperty.call(parent, token)) {
      throw new PatchError(`remove: missing key '${token}'`);
    }
    delete (parent as Record<string, JsonValue>)[token];
  } else {
    throw new PatchError(`remove: parent is a primitive`);
  }
  return doc;
}

function replaceOp(doc: JsonValue, path: string, value: JsonValue): JsonValue {
  if (path === '') return value;
  const { parent, token } = resolveParent(doc, path);
  if (Array.isArray(parent)) {
    const idx = parseArrayIndex(token, parent.length - 1, false);
    parent[idx] = value;
  } else if (parent !== null && typeof parent === 'object') {
    if (!Object.prototype.hasOwnProperty.call(parent, token)) {
      throw new PatchError(`replace: missing key '${token}'`);
    }
    (parent as Record<string, JsonValue>)[token] = value;
  } else {
    throw new PatchError(`replace: parent is a primitive`);
  }
  return doc;
}

function moveOp(doc: JsonValue, from: string, path: string): JsonValue {
  // RFC 6902 §4.4: "The 'from' location MUST NOT be a proper prefix of the
  // 'path' location" — you cannot move a value into itself.
  if (isPrefix(from, path)) {
    throw new PatchError(`move: from '${from}' is a prefix of path '${path}'`);
  }
  const value = resolvePointer(doc, from);
  const removed = clone(value);
  doc = removeOp(doc, from);
  return addOp(doc, path, removed);
}

function copyOp(doc: JsonValue, from: string, path: string): JsonValue {
  const value = resolvePointer(doc, from);
  return addOp(doc, path, clone(value));
}

// test: compare the value at `path` with op.value for deep equality. If
// they match, return the document unchanged; otherwise fail the patch.
export function testOp(doc: JsonValue, path: string, value: JsonValue): JsonValue {
  const actual = path === '' ? doc : resolvePointer(doc, path);
  if (!jsonEqual(actual, value)) {
    throw new PatchError(`test: value at '${path}' does not match`);
  }
  return doc;
}

function isPrefix(prefix: string, path: string): boolean {
  const a = parsePointer(prefix);
  const b = parsePointer(path);
  if (a.length > b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// diffJson: produce a patch that, applied to `a`, yields `b`. The output
// is not guaranteed to be minimal — we use a straightforward recursive
// strategy that emits replace/add/remove at the shallowest point of
// divergence. This is good enough for config-file diffing and matches the
// pattern most hand-written json-patch libraries ship with.
export function diffJson(a: JsonValue, b: JsonValue, basePath = ''): Operation[] {
  if (jsonEqual(a, b)) return [];
  if (
    a === null ||
    b === null ||
    typeof a !== typeof b ||
    Array.isArray(a) !== Array.isArray(b) ||
    typeof a !== 'object'
  ) {
    return [{ op: 'replace', path: basePath, value: clone(b) }];
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return diffArray(a, b, basePath);
  }
  return diffObject(a as Record<string, JsonValue>, b as Record<string, JsonValue>, basePath);
}

function diffObject(
  a: Record<string, JsonValue>,
  b: Record<string, JsonValue>,
  basePath: string,
): Operation[] {
  const ops: Operation[] = [];
  // Removals first so remaining indices/keys line up predictably.
  for (const k of Object.keys(a)) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) {
      ops.push({ op: 'remove', path: joinPath(basePath, k) });
    }
  }
  for (const k of Object.keys(b)) {
    if (!Object.prototype.hasOwnProperty.call(a, k)) {
      ops.push({ op: 'add', path: joinPath(basePath, k), value: clone(b[k]!) });
    } else {
      ops.push(...diffJson(a[k]!, b[k]!, joinPath(basePath, k)));
    }
  }
  return ops;
}

function diffArray(a: JsonValue[], b: JsonValue[], basePath: string): Operation[] {
  const ops: Operation[] = [];
  const common = Math.min(a.length, b.length);
  for (let i = 0; i < common; i++) {
    ops.push(...diffJson(a[i]!, b[i]!, joinPath(basePath, String(i))));
  }
  if (b.length > a.length) {
    for (let i = a.length; i < b.length; i++) {
      ops.push({ op: 'add', path: joinPath(basePath, '-'), value: clone(b[i]!) });
    }
  } else if (a.length > b.length) {
    // Remove from the tail so earlier indices stay valid.
    for (let i = a.length - 1; i >= b.length; i--) {
      ops.push({ op: 'remove', path: joinPath(basePath, String(i)) });
    }
  }
  return ops;
}

function joinPath(base: string, token: string): string {
  // Escape per RFC 6901 (~ → ~0, / → ~1) and append.
  const escaped = token.replace(/~/g, '~0').replace(/\//g, '~1');
  return base + '/' + escaped;
}
