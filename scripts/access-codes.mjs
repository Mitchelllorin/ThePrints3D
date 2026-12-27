#!/usr/bin/env node
/**
 * Issue and revoke access codes for the browser versions of the apps.
 *
 *   node scripts/access-codes.mjs new S06        make a code for ID S06, print it once
 *   node scripts/access-codes.mjs revoke S06     stop that code working
 *   node scripts/access-codes.mjs list           IDs on the list
 *   node scripts/access-codes.mjs check ABCDE-FGHJK   is this code active?
 *
 * The list is src/access/codes.json. It holds an ID and a fingerprint of each
 * code, never the code itself, and never who has it: keep that in your own
 * ledger. The file is the same in every app in the family, so after a change
 * copy it to the other apps and merge, and each app's browser copy picks it up
 * on its next deploy.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomInt, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../src/access/codes.json', import.meta.url));
// No 0/O, 1/I/L: a code read out over the phone or copied off a board stays right.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const normalize = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hash = (code, salt) => createHash('sha256').update(`${salt}:${normalize(code)}`).digest('hex');
const read = () => JSON.parse(readFileSync(FILE, 'utf8'));
const write = (list) => writeFileSync(FILE, JSON.stringify(list, null, 2) + '\n');

function makeCode() {
  let s = '';
  for (let i = 0; i < 10; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

const [cmd, arg] = process.argv.slice(2);
const list = read();

if (cmd === 'new') {
  const id = String(arg ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2,8}$/.test(id)) throw new Error('Give an ID of 2 to 8 letters or digits, e.g. S06.');
  if (list.codes.some((c) => c.id === id)) throw new Error(`${id} is already on the list. Revoke it first to replace it.`);
  const code = makeCode();
  list.codes.push({ id, hash: hash(code, list.salt) });
  write(list);
  console.log(`${id}  ${code}`);
} else if (cmd === 'revoke') {
  const id = String(arg ?? '').trim().toUpperCase();
  const before = list.codes.length;
  list.codes = list.codes.filter((c) => c.id !== id);
  if (list.codes.length === before) throw new Error(`${id} is not on the list.`);
  write(list);
  console.log(`${id} revoked.`);
} else if (cmd === 'list') {
  for (const c of list.codes) console.log(c.id);
} else if (cmd === 'check') {
  const h = hash(arg, list.salt);
  const hit = list.codes.find((c) => c.hash === h);
  console.log(hit ? `Active: ${hit.id}` : 'Not active.');
} else {
  console.log('Usage: node scripts/access-codes.mjs new <ID> | revoke <ID> | list | check <CODE>');
}
