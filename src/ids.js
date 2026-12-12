import { randomBytes, randomInt } from 'node:crypto';

const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I

const pick = (alphabet, n) => Array.from({ length: n }, () => alphabet[randomInt(alphabet.length)]).join('');

export const newId = (prefix) => `${prefix}_${pick(ALNUM, 10)}`;
export const newCode = () => pick(CODE, 8);
export const newToken = () => randomBytes(32).toString('hex');
