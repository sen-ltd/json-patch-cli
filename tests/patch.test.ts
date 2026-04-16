import { describe, expect, it } from 'vitest';
import { applyPatch, diffJson, jsonEqual, PatchError, testOp } from '../src/patch.js';
import type { JsonValue } from '../src/pointer.js';

describe('applyPatch — individual operations', () => {
  it('add: inserts into an object', () => {
    const doc = { foo: 'bar' };
    const result = applyPatch(doc, [{ op: 'add', path: '/baz', value: 'qux' }]);
    expect(result).toEqual({ foo: 'bar', baz: 'qux' });
    // Input untouched.
    expect(doc).toEqual({ foo: 'bar' });
  });

  it('add: inserts into an array at index', () => {
    const result = applyPatch([1, 2, 4], [{ op: 'add', path: '/2', value: 3 }]);
    expect(result).toEqual([1, 2, 3, 4]);
  });

  it('add: appends with "-" token', () => {
    const result = applyPatch([1, 2], [{ op: 'add', path: '/-', value: 3 }]);
    expect(result).toEqual([1, 2, 3]);
  });

  it('add: replaces the whole document when path is empty', () => {
    const result = applyPatch({ a: 1 }, [{ op: 'add', path: '', value: { b: 2 } }]);
    expect(result).toEqual({ b: 2 });
  });

  it('remove: deletes an object member', () => {
    const result = applyPatch({ a: 1, b: 2 }, [{ op: 'remove', path: '/a' }]);
    expect(result).toEqual({ b: 2 });
  });

  it('remove: splices an array element', () => {
    const result = applyPatch([1, 2, 3], [{ op: 'remove', path: '/1' }]);
    expect(result).toEqual([1, 3]);
  });

  it('replace: updates an existing member', () => {
    const result = applyPatch({ a: 1 }, [{ op: 'replace', path: '/a', value: 2 }]);
    expect(result).toEqual({ a: 2 });
  });

  it('replace: rejects missing keys', () => {
    expect(() => applyPatch({ a: 1 }, [{ op: 'replace', path: '/b', value: 2 }])).toThrow(
      PatchError,
    );
  });

  it('move: relocates a value', () => {
    const result = applyPatch({ a: 1, b: 2 }, [{ op: 'move', from: '/a', path: '/c' }]);
    expect(result).toEqual({ b: 2, c: 1 });
  });

  it('move: rejects moving a value into its own subtree', () => {
    expect(() =>
      applyPatch({ a: { b: 1 } }, [{ op: 'move', from: '/a', path: '/a/c' }]),
    ).toThrow(PatchError);
  });

  it('copy: duplicates a value', () => {
    const result = applyPatch({ a: 1 }, [{ op: 'copy', from: '/a', path: '/b' }]);
    expect(result).toEqual({ a: 1, b: 1 });
  });

  it('test: passes on equal value', () => {
    const result = applyPatch({ a: 1 }, [{ op: 'test', path: '/a', value: 1 }]);
    expect(result).toEqual({ a: 1 });
  });

  it('test: fails on mismatched value', () => {
    expect(() => applyPatch({ a: 1 }, [{ op: 'test', path: '/a', value: 2 }])).toThrow(PatchError);
  });

  it('rejects unknown operations', () => {
    const bad = [{ op: 'explode', path: '/a' }] as unknown as Parameters<typeof applyPatch>[1];
    expect(() => applyPatch({ a: 1 }, bad)).toThrow(PatchError);
  });
});

describe('applyPatch — RFC 6902 appendix A examples', () => {
  // These are verbatim from RFC 6902 Appendix A. They are the canonical
  // conformance tests for any JSON Patch implementation.
  it('A.1: add an object member', () => {
    const doc: JsonValue = { foo: 'bar' };
    const patch = [{ op: 'add' as const, path: '/baz', value: 'qux' }];
    expect(applyPatch(doc, patch)).toEqual({ baz: 'qux', foo: 'bar' });
  });

  it('A.2: add an array element', () => {
    const doc: JsonValue = { foo: ['bar', 'baz'] };
    const patch = [{ op: 'add' as const, path: '/foo/1', value: 'qux' }];
    expect(applyPatch(doc, patch)).toEqual({ foo: ['bar', 'qux', 'baz'] });
  });

  it('A.3: remove an object member', () => {
    const doc: JsonValue = { baz: 'qux', foo: 'bar' };
    expect(applyPatch(doc, [{ op: 'remove', path: '/baz' }])).toEqual({ foo: 'bar' });
  });

  it('A.4: remove an array element', () => {
    const doc: JsonValue = { foo: ['bar', 'qux', 'baz'] };
    expect(applyPatch(doc, [{ op: 'remove', path: '/foo/1' }])).toEqual({ foo: ['bar', 'baz'] });
  });

  it('A.5: replace a value', () => {
    const doc: JsonValue = { baz: 'qux', foo: 'bar' };
    expect(applyPatch(doc, [{ op: 'replace', path: '/baz', value: 'boo' }])).toEqual({
      baz: 'boo',
      foo: 'bar',
    });
  });

  it('A.6: move a value', () => {
    const doc: JsonValue = {
      foo: { bar: 'baz', waldo: 'fred' },
      qux: { corge: 'grault' },
    };
    const patch = [{ op: 'move' as const, from: '/foo/waldo', path: '/qux/thud' }];
    expect(applyPatch(doc, patch)).toEqual({
      foo: { bar: 'baz' },
      qux: { corge: 'grault', thud: 'fred' },
    });
  });

  it('A.7: move an array element', () => {
    const doc: JsonValue = { foo: ['all', 'grass', 'cows', 'eat'] };
    const patch = [{ op: 'move' as const, from: '/foo/1', path: '/foo/3' }];
    expect(applyPatch(doc, patch)).toEqual({ foo: ['all', 'cows', 'eat', 'grass'] });
  });

  it('A.8: test successful', () => {
    const doc: JsonValue = { baz: 'qux', foo: ['a', 2, 'c'] };
    const patch = [
      { op: 'test' as const, path: '/baz', value: 'qux' },
      { op: 'test' as const, path: '/foo/1', value: 2 },
    ];
    expect(applyPatch(doc, patch)).toEqual(doc);
  });

  it('A.9: test fails on value mismatch', () => {
    const doc: JsonValue = { baz: 'qux' };
    expect(() => applyPatch(doc, [{ op: 'test', path: '/baz', value: 'bar' }])).toThrow(PatchError);
  });

  it('A.10: adding a nested member object', () => {
    const doc: JsonValue = { foo: 'bar' };
    const patch = [{ op: 'add' as const, path: '/child', value: { grandchild: {} } }];
    expect(applyPatch(doc, patch)).toEqual({ foo: 'bar', child: { grandchild: {} } });
  });

  it('A.16: adding an array value', () => {
    const doc: JsonValue = { foo: ['bar'] };
    const patch = [{ op: 'add' as const, path: '/foo/-', value: ['abc', 'def'] }];
    expect(applyPatch(doc, patch)).toEqual({ foo: ['bar', ['abc', 'def']] });
  });
});

describe('diffJson', () => {
  it('returns an empty patch for equal documents', () => {
    expect(diffJson({ a: 1 }, { a: 1 })).toEqual([]);
  });

  it('produces a patch that round-trips: apply(diff(a, b)) === b', () => {
    const a: JsonValue = { name: 'sen', tags: ['one', 'two'], meta: { stars: 1 } };
    const b: JsonValue = { name: 'sen', tags: ['one', 'three', 'four'], meta: { stars: 2 } };
    const patch = diffJson(a, b);
    expect(patch.length).toBeGreaterThan(0);
    expect(applyPatch(a, patch)).toEqual(b);
  });

  it('round-trips with array growth and shrinkage', () => {
    const a: JsonValue = [1, 2, 3, 4, 5];
    const b: JsonValue = [1, 2];
    expect(applyPatch(a, diffJson(a, b))).toEqual(b);

    const c: JsonValue = [1];
    const d: JsonValue = [1, 2, 3];
    expect(applyPatch(c, diffJson(c, d))).toEqual(d);
  });

  it('round-trips with type changes', () => {
    const a: JsonValue = { x: 1 };
    const b: JsonValue = { x: 'one' };
    expect(applyPatch(a, diffJson(a, b))).toEqual(b);
  });

  it('handles keys containing slashes and tildes', () => {
    const a: JsonValue = { 'a/b': 1, 'c~d': 2 };
    const b: JsonValue = { 'a/b': 9, 'c~d': 2 };
    const patch = diffJson(a, b);
    expect(applyPatch(a, patch)).toEqual(b);
  });
});

describe('jsonEqual and testOp', () => {
  it('jsonEqual compares objects ignoring key order', () => {
    expect(jsonEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(jsonEqual([1, 2], [1, 2])).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });

  it('testOp returns the doc unchanged on success', () => {
    const doc: JsonValue = { a: 1 };
    expect(testOp(doc, '/a', 1)).toBe(doc);
  });
});
