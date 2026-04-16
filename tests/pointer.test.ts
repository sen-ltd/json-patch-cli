import { describe, expect, it } from 'vitest';
import {
  escapeToken,
  formatPointer,
  parsePointer,
  PointerError,
  resolvePointer,
  unescapeToken,
} from '../src/pointer.js';

describe('JSON Pointer (RFC 6901)', () => {
  it('parses empty string as root', () => {
    expect(parsePointer('')).toEqual([]);
  });

  it('parses simple path', () => {
    expect(parsePointer('/foo/bar/0')).toEqual(['foo', 'bar', '0']);
  });

  it('unescapes ~1 and ~0 in the correct order', () => {
    expect(unescapeToken('~1')).toBe('/');
    expect(unescapeToken('~0')).toBe('~');
    // ~01 must decode to ~1 (tilde followed by one), NOT to / (which would
    // happen if ~0 were decoded before ~1).
    expect(unescapeToken('~01')).toBe('~1');
  });

  it('escapes / and ~ for round-trip', () => {
    const token = 'a/b~c';
    expect(escapeToken(token)).toBe('a~1b~0c');
    expect(unescapeToken(escapeToken(token))).toBe(token);
  });

  it('rejects pointers that do not start with /', () => {
    expect(() => parsePointer('foo')).toThrow(PointerError);
  });

  it('resolves RFC 6901 appendix examples', () => {
    const doc = {
      foo: ['bar', 'baz'],
      '': 0,
      'a/b': 1,
      'c%d': 2,
      'e^f': 3,
      'g|h': 4,
      'i\\j': 5,
      'k"l': 6,
      ' ': 7,
      'm~n': 8,
    };
    expect(resolvePointer(doc, '')).toBe(doc);
    expect(resolvePointer(doc, '/foo')).toEqual(['bar', 'baz']);
    expect(resolvePointer(doc, '/foo/0')).toBe('bar');
    expect(resolvePointer(doc, '/')).toBe(0);
    expect(resolvePointer(doc, '/a~1b')).toBe(1);
    expect(resolvePointer(doc, '/c%d')).toBe(2);
    expect(resolvePointer(doc, '/e^f')).toBe(3);
    expect(resolvePointer(doc, '/g|h')).toBe(4);
    expect(resolvePointer(doc, '/i\\j')).toBe(5);
    expect(resolvePointer(doc, '/k"l')).toBe(6);
    expect(resolvePointer(doc, '/ ')).toBe(7);
    expect(resolvePointer(doc, '/m~0n')).toBe(8);
  });

  it('formats tokens with escaping', () => {
    expect(formatPointer(['foo', 'a/b', 'm~n'])).toBe('/foo/a~1b/m~0n');
    expect(formatPointer([])).toBe('');
  });

  it('throws on missing keys', () => {
    expect(() => resolvePointer({ a: 1 }, '/b')).toThrow(PointerError);
  });
});
