/** A small deterministic generator, seeded by text. */
export function seeded(text: string): () => number {
	let state = 2166136261;
	for (let i = 0; i < text.length; i++) {
		state ^= text.charCodeAt(i);
		state = Math.imul(state, 16777619);
	}
	return () => {
		state = Math.imul(state ^ (state >>> 15), 2246822507);
		state = Math.imul(state ^ (state >>> 13), 3266489909);
		state ^= state >>> 16;
		return (state >>> 0) / 4294967296;
	};
}
