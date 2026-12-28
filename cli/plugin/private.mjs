/**
 * What a folder we give away must not say about who built it: a home folder of
 * any system, the name they log in with, an email address. Every file is read,
 * binaries too, as bytes, as UTF-8 and as UTF-16.
 */

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { basename, join, relative } from 'node:path';
import { inflateSync } from 'node:zlib';

/** A licence has to say whose it is. */
const LICENCES = new Set(['LICENSE', 'THIRD-PARTY-LICENSES.txt']);

/** Names a machine gives, which name nobody and are ordinary words besides. */
const NOBODY = new Set(['root', 'runner', 'user', 'admin', 'ubuntu', 'node', 'build']);

const HOME = /(?:[a-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+|(?<![\w.])\/(?:home|Users)\/|(?<![\w./])\/root\/)[\p{L}\p{M}\p{N}_.$ -]+/iu;
const EMAIL = /[\w.%+-]{2,}@(?:[a-z0-9-]+\.)+[a-z]{2,}/i;

/**
 * A login as it may be written: with its parts apart, together, or joined by a
 * dot or a dash. A whole word, or a short one would be found inside others.
 */
function written(name) {
	const parts = name.split(/[ ._-]+/).map((part) => part.replace(/[\\^$*+?()[\]{}|/]/g, '\\$&'));
	return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[ ._-]?')}(?![\\p{L}\\p{N}])`, 'iu');
}

function names() {
	const logins = new Set([userInfo().username, process.env.USERNAME, process.env.USER, basename(homedir())]);
	return [...logins].filter((name) => name && name.length > 2 && !NOBODY.has(name.toLowerCase())).map(written);
}

/** The text of a file every way it could be holding some. */
function readings(data) {
	const texts = [data.toString('latin1'), data.toString('utf8'), data.toString('utf16le'), data.subarray(1).toString('utf16le')];
	// A picture may carry text packed: compressed chunks of a PNG.
	if (data.subarray(1, 4).toString('latin1') === 'PNG') {
		for (let at = 8; at + 12 <= data.length; at += 12 + data.readUInt32BE(at)) {
			const kind = data.toString('latin1', at + 4, at + 8);
			if (kind !== 'zTXt' && kind !== 'iCCP' && kind !== 'iTXt') continue;
			const body = data.subarray(at + 8, at + 8 + data.readUInt32BE(at));
			const keyword = body.indexOf(0);
			if (kind !== 'iTXt') texts.push(inflateSync(body.subarray(keyword + 2)).toString('latin1'));
			// International text says whether it is packed, and names its language twice before it starts.
			else if (body[keyword + 1] === 1) texts.push(inflateSync(body.subarray(body.indexOf(0, body.indexOf(0, keyword + 3) + 1) + 1)).toString('utf8'));
		}
	}
	return texts;
}

const files = (folder) =>
	readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(folder, e.name)) : [join(folder, e.name)]));

/** Each thing a file of the folder says that it should not, as `file: kind "what"`. */
export function leaks(folder) {
	const sought = [['home folder', HOME], ...names().map((name) => ['user name', name]), ['email', EMAIL]];
	return files(folder).flatMap((file) => {
		const path = relative(folder, file).replaceAll('\\', '/');
		const texts = readings(readFileSync(file));
		return sought.flatMap(([kind, pattern]) => {
			if (kind === 'email' && LICENCES.has(path)) return [];
			const found = texts.map((text) => pattern.exec(text)?.[0]).find(Boolean);
			return found ? [`${path}: ${kind} "${found}"`] : [];
		});
	});
}

/** Removes the folder and throws where it says who built it, or where the search could not read it through. */
export function removeUnlessClean(folder) {
	let clean = false;
	try {
		const said = leaks(folder);
		if (said.length > 0) throw new Error(`The plugin says who built it, so it is not kept:\n${said.join('\n')}`);
		clean = true;
	} finally {
		if (!clean) rmSync(folder, { recursive: true, force: true });
	}
}
