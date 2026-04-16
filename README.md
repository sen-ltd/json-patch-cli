# json-patch-cli

Zero-runtime-dependency TypeScript CLI for **RFC 6902 JSON Patch**. Apply patches, compute diffs, and run test-op guards against JSON documents. The RFC 6901 JSON Pointer layer and all six patch operations (`add`, `remove`, `replace`, `move`, `copy`, `test`) are implemented by hand — the point of the entry is to show what a compliant implementation looks like end-to-end, not to wrap an existing library.

## Why

`jq` can mutate JSON but its language is ad-hoc. `jsonpatch` tools exist but most pull in a handful of dependencies and skip the `test` op in their CLI. This tool fits in one binary, speaks the standard, and makes the `test` op a first-class command so you can use it as a guard before risky edits.

## Install / Run

### Docker

```sh
docker build -t json-patch-cli .
docker run --rm -v "$PWD":/work -w /work json-patch-cli apply source.json patch.json
```

### Clone and build

```sh
git clone https://github.com/sen-ltd/json-patch-cli.git
cd json-patch-cli
npm install
npm run build
node dist/cli.js --help
```

## Commands

```
json-patch apply <source.json> <patch.json> [--indent N|--compact] [--in-place]
json-patch diff  <a.json> <b.json>          [--indent N|--compact]
json-patch test  <source.json> <patch.json>
```

- **apply** — apply every op in the patch file and write the result to stdout (or back to `source.json` with `--in-place`).
- **diff** — emit a JSON Patch that, when applied to `a.json`, yields `b.json`. The output is not guaranteed to be minimal but round-trips correctly.
- **test** — run only the `test` ops in a patch file. Exits 0 if every `test` passes, 1 on first failure, 2 on usage errors. Useful as a pre-flight guard in shell scripts.

## Example

```sh
$ cat config.json
{"version": "1.0.0", "features": ["cli"]}

$ cat changes.patch.json
[
  {"op": "test",    "path": "/version",    "value": "1.0.0"},
  {"op": "replace", "path": "/version",    "value": "1.1.0"},
  {"op": "add",     "path": "/features/-", "value": "docs"}
]

$ json-patch apply config.json changes.patch.json
{
  "version": "1.1.0",
  "features": [
    "cli",
    "docs"
  ]
}
```

## Layout

```
src/
  pointer.ts   RFC 6901 JSON Pointer parse/resolve/escape
  patch.ts     RFC 6902 applyPatch, diffJson, testOp, jsonEqual
  cli.ts       parseArgs, subcommands, JSON I/O
tests/
  pointer.test.ts   RFC 6901 appendix examples + edge cases
  patch.test.ts     Each op + RFC 6902 appendix A conformance tests
Dockerfile       node:20-alpine multi-stage, non-root
```

## Testing

```sh
npm test
```

40 tests covering:

- RFC 6901 pointer parsing, escape order (`~01` must decode to `~1`, not `/`), appendix examples
- Every RFC 6902 operation in isolation
- RFC 6902 Appendix A conformance examples (A.1 through A.16)
- `diffJson` round-trip property: `apply(diff(a, b)) === b`
- Array growth, shrinkage, and type-change diffs
- Keys containing `/` and `~`

## License

MIT © 2026 SEN LLC

<!-- sen-publish:links -->
## Links

- 📝 dev.to: https://dev.to/sendotltd/writing-a-compliant-rfc-6902-json-patch-cli-in-one-evening-zero-runtime-deps-2amf
<!-- /sen-publish:links -->
