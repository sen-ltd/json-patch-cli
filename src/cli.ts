#!/usr/bin/env node
// json-patch CLI entry point.
//
// Commands:
//   apply <source.json> <patch.json>   Apply a patch, print the result.
//   diff  <a.json> <b.json>            Emit a patch that turns a into b.
//   test  <source.json> <patch.json>   Run only the test ops in a patch;
//                                       exit 0 if all pass, 1 otherwise.
//
// Flags:
//   --indent <n>  Pretty-print JSON output with n-space indent (default 2)
//   --compact     Emit compact JSON (no whitespace)
//   --in-place    For apply: write the result back to source.json
//   -h,--help     Show usage and exit 0

import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { applyPatch, diffJson, type Operation, PatchError, testOp } from './patch.js';
import type { JsonValue } from './pointer.js';

const USAGE = `json-patch — RFC 6902 JSON Patch CLI

USAGE
  json-patch apply <source.json> <patch.json> [--indent N|--compact] [--in-place]
  json-patch diff  <a.json> <b.json>          [--indent N|--compact]
  json-patch test  <source.json> <patch.json>
  json-patch --help

EXAMPLES
  json-patch apply config.json changes.patch.json
  json-patch diff old.json new.json > changes.patch.json
  json-patch test state.json guard.patch.json && echo ok
`;

export function run(argv: string[]): number {
  if (argv.length === 0 || argv[0] === '-h' || argv[0] === '--help') {
    process.stdout.write(USAGE);
    return 0;
  }
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'apply':
        return cmdApply(rest);
      case 'diff':
        return cmdDiff(rest);
      case 'test':
        return cmdTest(rest);
      default:
        process.stderr.write(`unknown command: ${command}\n\n${USAGE}`);
        return 2;
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    process.stderr.write(`error: ${msg}\n`);
    return 1;
  }
}

function cmdApply(args: string[]): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      indent: { type: 'string' },
      compact: { type: 'boolean' },
      'in-place': { type: 'boolean' },
    },
  });
  if (positionals.length !== 2) {
    process.stderr.write(`apply: expected <source.json> <patch.json>\n`);
    return 2;
  }
  const [sourcePath, patchPath] = positionals as [string, string];
  const source = readJson(sourcePath);
  const patch = readPatch(patchPath);
  const result = applyPatch(source, patch);
  const text = formatJson(result, values);
  if (values['in-place']) {
    writeFileSync(sourcePath, text + '\n');
  } else {
    process.stdout.write(text + '\n');
  }
  return 0;
}

function cmdDiff(args: string[]): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      indent: { type: 'string' },
      compact: { type: 'boolean' },
    },
  });
  if (positionals.length !== 2) {
    process.stderr.write(`diff: expected <a.json> <b.json>\n`);
    return 2;
  }
  const [aPath, bPath] = positionals as [string, string];
  const a = readJson(aPath);
  const b = readJson(bPath);
  const patch = diffJson(a, b);
  process.stdout.write(formatJson(patch as unknown as JsonValue, values) + '\n');
  return 0;
}

function cmdTest(args: string[]): number {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  if (positionals.length !== 2) {
    process.stderr.write(`test: expected <source.json> <patch.json>\n`);
    return 2;
  }
  const [sourcePath, patchPath] = positionals as [string, string];
  const source = readJson(sourcePath);
  const patch = readPatch(patchPath);
  const testOps = patch.filter((o): o is Extract<Operation, { op: 'test' }> => o.op === 'test');
  if (testOps.length === 0) {
    process.stderr.write(`test: patch contains no test operations\n`);
    return 2;
  }
  let failed = 0;
  for (const op of testOps) {
    try {
      testOp(source, op.path, op.value);
      process.stdout.write(`ok    ${op.path}\n`);
    } catch (e) {
      failed++;
      const msg = e instanceof PatchError ? e.message : String(e);
      process.stdout.write(`FAIL  ${op.path}  (${msg})\n`);
    }
  }
  return failed === 0 ? 0 : 1;
}

function readJson(path: string): JsonValue {
  const raw = readFileSync(path, 'utf8');
  try {
    return JSON.parse(raw) as JsonValue;
  } catch (e) {
    throw new Error(`${path}: invalid JSON (${(e as Error).message})`);
  }
}

function readPatch(path: string): Operation[] {
  const value = readJson(path);
  if (!Array.isArray(value)) {
    throw new Error(`${path}: patch must be a JSON array of operations`);
  }
  return value as unknown as Operation[];
}

function formatJson(value: JsonValue, values: { indent?: string; compact?: boolean }): string {
  if (values.compact) return JSON.stringify(value);
  const indent = values.indent ? Number(values.indent) : 2;
  if (!Number.isInteger(indent) || indent < 0 || indent > 10) {
    throw new Error(`--indent must be an integer between 0 and 10`);
  }
  return JSON.stringify(value, null, indent);
}

const invokedDirectly =
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith('/dist/cli.js') ||
  process.argv[1]?.endsWith('\\dist\\cli.js');
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
