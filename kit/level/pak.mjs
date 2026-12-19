// Minimal reader for one file inside a (zip64, deflate/zstd) game pak, no extraction to disk.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function readFromPak(pak, name) {
	const fd = fs.openSync(pak, 'r');
	try { return readEntry(fd, pak, name); }
	finally { fs.closeSync(fd); }
}

function readEntry(fd, pak, name) {
	const size = fs.fstatSync(fd).size;
	const tl = Math.min(size, 70000);
	const tb = Buffer.alloc(tl);
	fs.readSync(fd, tb, 0, tl, size - tl);
	const e = tb.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
	if (e < 0 || e + 22 > tb.length) throw new Error(`Invalid ZIP directory in ${pak}`);
	let cdSize = tb.readUInt32LE(e + 12), cdOff = tb.readUInt32LE(e + 16);
	const l = tb.lastIndexOf(Buffer.from([0x50, 0x4b, 6, 7]));
	if (l >= 0 && cdOff === 0xffffffff) {
		const o = Number(tb.readBigUInt64LE(l + 8));
		const b = Buffer.alloc(56);
		fs.readSync(fd, b, 0, 56, o);
		cdSize = Number(b.readBigUInt64LE(40));
		cdOff = Number(b.readBigUInt64LE(48));
	}
	const cd = Buffer.alloc(cdSize);
	fs.readSync(fd, cd, 0, cdSize, cdOff);
	for (let p = 0; p < cdSize;) {
		const method = cd.readUInt16LE(p + 10);
		let csz = cd.readUInt32LE(p + 20), usz = cd.readUInt32LE(p + 24);
		const fl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
		let lo = cd.readUInt32LE(p + 42);
		const nm = cd.toString('utf8', p + 46, p + 46 + fl);
		if (nm === name) {
			for (let q = p + 46 + fl, end = q + el; q < end;) {
				const id = cd.readUInt16LE(q), sz = cd.readUInt16LE(q + 2);
				if (id === 1) {
					let r = q + 4;
					if (usz === 0xffffffff) { usz = Number(cd.readBigUInt64LE(r)); r += 8; }
					if (csz === 0xffffffff) { csz = Number(cd.readBigUInt64LE(r)); r += 8; }
					if (lo === 0xffffffff) lo = Number(cd.readBigUInt64LE(r));
				}
				q += 4 + sz;
			}
			const lh = Buffer.alloc(30);
			fs.readSync(fd, lh, 0, 30, lo);
			const data = Buffer.alloc(csz);
			fs.readSync(fd, data, 0, csz, lo + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28));
			if (method === 0) return data;
			if (method === 8) return zlib.inflateRawSync(data);
			if (method === 93) return zlib.zstdDecompressSync(data);
			throw new Error(`unsupported compression ${method}`);
		}
		p += 46 + fl + el + cl;
	}
	throw new Error(`${name} not found in ${pak}`);
}
