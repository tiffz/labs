#!/usr/bin/env node
/**
 * Which e2e legs ci.yml starts, as `legs=[...]` in $GITHUB_OUTPUT (e2eRepeat.mjs).
 *
 *   node scripts/ciE2eLegs.mjs origin/main scoped   on a pull request
 *   node scripts/ciE2eLegs.mjs '' full              on a push, which repeats nothing
 */
import { appendFileSync } from 'node:fs';
import { changedSpecs, e2eLegs } from './e2eRepeat.mjs';

const baseRef = process.argv[2];
const mode = process.argv[3] || 'full';
const specs = mode !== 'skip' && baseRef ? changedSpecs(baseRef) : [];
const line = `legs=${JSON.stringify(e2eLegs(specs, mode))}`;
console.log(line);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
