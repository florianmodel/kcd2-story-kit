// Deterministic guids shared by level cloning and scheduler data.
// Data3 is forced to 4xxx: every shipped guid has Data3 starting with 0/1/4/5, so the scheduler key
// (decimal of Data3+Data2+Data1) stays below 2^63.
import crypto from 'node:crypto';

export const hash = (t) => crypto.createHash('sha1').update(t).digest('hex');
export const newGuid = (seed) => { const h = hash(seed); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(12, 15)}`; };
export const newUuid = (seed) => { const h = hash(seed); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
// scheduler.xml key of an entity guid text "aaaaaaaa-bbbb-cccc": unsigned decimal of 0xCCCCBBBBAAAAAAAA
export const schedKey = (guid) => { const [a, b, c] = guid.split('-'); return BigInt('0x' + c + b + a).toString(); };
