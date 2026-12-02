/**
 * TESTER CODES — free Pro, forever, for the people who tested the app.
 *
 * Mitchell, 2 Dec 2026: the testers (and Mitchell) were promised everything
 * free for good, and on a Play Store install there was no way in. Play promo
 * codes were the plan, but nothing in the app took a code, and the bench's
 * test unlock is stripped from every store build on purpose. So this is the
 * way in, and it ships in every build, production included.
 *
 * ONE CODE PER PERSON. Codes look like P3D-ABCD-EFGH. Only their SHA-256
 * hashes are in the app, never the codes, so reading the bundle does not hand
 * one out. The code itself is not kept on the phone either: the hash of the
 * one that matched is, and it is checked against this list on every read. So
 * if a code gets passed around, delete its line here and the next build locks
 * it on every phone that used it, and no one else's.
 *
 * Typing it once unlocks Pro on that phone until the app's data is cleared or
 * it is reinstalled; then the same code works again. It opens the gates like a
 * purchase does but does not pretend to be one: Restore purchase still reports
 * what Play says.
 *
 * To add a person: hash 'theprints3d-tester:' + the code in capitals with the
 * dashes taken out, and add the hex here.
 */
import { sha256Hex } from './sha256'

const SALT = 'theprints3d-tester:'
const STORAGE_KEY = 'theprints3d.tester'

/** The codes that open Pro. The number is who it was given to, in Mitchell's list. */
export const TESTER_CODE_HASHES: ReadonlySet<string> = new Set([
  '9f13b5f20d3726f9cd174d7efd9eccb54c00fdafd018aeec16a19228bdaa408a', // 01
  'dfb2d15854d81cd62057640f6969d5c4cb755a3b1aed64c30a7c7ee38f575681', // 02
  'dbfb34a348d0c7cecda2711ba9f74481646ff883cea07eae6bf964a1b523f3fd', // 03
  '96e27454b7190ea9a2435a0436bcd6845bc23037b8989b3ff9e067cec782c6eb', // 04
  'f5313caa79107f82fe42ccc24aab99ddbc0be0302893d2c3380b5ecd46269305', // 05
  'ffb610a4be1b3017a1bd73c19fcbb4ff43fee6549c0c783712243757cada3bfc', // 06
  '8e09889d83f376f62e29523b74a95fb657009077ab94adcfdac8ca662ea156c1', // 07
  'b270de0e00686460ac074b896ab6cb7787665d859becb09d309bd6b48b8c9315', // 08
  '459dc8c9565206b1417fcbfc4c030eec67508806a26dc9ea3b1e39abb750a16c', // 09
  'b6e00ddf5ac8c508b1295cbc071137bcb89f3d40ee68c7db937628d5c42830dd', // 10
  '9ea5aaf23c261653c82b22942000bce63f38c7f5b5474a5a83a1723033b91b5b', // 11
  '1a86d252fbdf3fe6e24cd6c7152b44cf5060f6fcca24aafcbcc5b6a09a1ff1a8', // 12
  '3b47987e3a36d22506421fe72ef8df0a5970b879f391290e8f77276072c850aa', // 13
  '33f56a19ebd4e78327f8513c7bdf166b639b0d8ee70bbece9a372f4f7a924047', // 14
  'b9c0a1c095d4cce284af2713f6c6e3a8f4cb7dc1ac5a0224f2c6637e16d16fe6', // 15
  '913a6a4298163890cf5045f60cbc5ef2e4e311661ef732815800616273b275b5', // 16
  'ca191d8546761a444b296b9f93d8d6522d0ec84cdaf85c075d177e59d09e3c88', // 17
  '548643de5dc1e4d10a2920a4e806e6c10ae7550afde4803573d5ce80c8c62fea', // 18
  '7460ec3327455d4acc397ec99323b676f98509bc1e38c7d7a4933f9c6a6c0a89', // 19
  'ba136862b6fb3fb10f43630c1eb630889568be892da07daa3eac8a4792e9d9b1', // 20
  '5bf38246b5423da288e330f35d203e88d586d6473200083cfa2e6da738158146', // 21
  'b15640305c3d78a92a67ce614428a21e8e7f5326f1e3563d5e5f993fd0b9e207', // 22
  '60ba1602f11e33891b79e38238bac9a23d9993b877b7673b03259e2dbe324b33', // 23
  '76fbf4b477c4c2d1198dc0345c7cb359cf0090cfc127a55213f926b7322edda0', // 24
  '5664912855bf634fc116618c4c150a9eb93acabc5dce5178b590c49feede1df6', // 25
])

/** Capitals and digits only: "p3d-abcd efgh" and "P3DABCDEFGH" are the same code. */
export function normaliseTesterCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function testerCodeHash(input: string): string {
  return sha256Hex(SALT + normaliseTesterCode(input))
}

/** Whether a tester code has been accepted on this phone and is still on the list. */
export function readTesterUnlock(): boolean {
  try {
    const h = localStorage.getItem(STORAGE_KEY)
    return !!h && TESTER_CODE_HASHES.has(h)
  } catch {
    return false
  }
}

/** Check a code; only a match is remembered. */
export function tryTesterCode(input: string): boolean {
  if (normaliseTesterCode(input).length < 8) return false
  const h = testerCodeHash(input)
  if (!TESTER_CODE_HASHES.has(h)) return false
  try {
    localStorage.setItem(STORAGE_KEY, h)
  } catch {
    /* storage off: nothing to remember, and the check fails on the next read */
    return false
  }
  return true
}
