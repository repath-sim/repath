/**
 * The 3D board on a canvas: pieces joined into a few meshes, a camera, the
 * light, and a frame drawn only when something asked for one.
 *
 * The one file that needs a GPU, with the materials and the light it uses.
 * What it draws is decided before it: the scene in `scene.ts`, the camera in
 * `camera.ts`, each shape's faces in `solids.ts`.
 */

import {
	BufferAttribute,
	BufferGeometry,
	CanvasTexture,
	Color,
	DataTexture,
	Group,
	InstancedMesh,
	LinearFilter,
	Material,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	NeutralToneMapping,
	OrthographicCamera,
	PCFShadowMap,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	SRGBColorSpace,
	Sprite,
	SpriteMaterial,
	Quaternion,
	Vector3,
	WebGLRenderer,
	type InstancedBufferAttribute,
	type MeshStandardMaterial,
	type WebGLRenderTarget
} from 'three';
import { BOARD_COLOURS } from '../colours';
import { FIELD_OF_VIEW, type Frame } from './camera';
import { DOT_TRIANGLES, DOT_VALUES, Dots } from './dots';
import { mixColour } from './inks';
import { insetHalfExtent, type InsetBox } from './inset';
import { CARRIER_PRINT, CHIP_NAMES, LABELS, PROBE_PRINT, isPrintOnly } from './labels';
import { aimKey, keyLight, roomLight } from './light';
import type { Painter } from '../../canvas/painter';
import { LENS_GAIN, type Glow, type LiveLook, type Screen } from './live';
import { TINT } from './marks';
import {
	glowMaterial,
	holeGeometry,
	holeMaterial,
	lensMaterial,
	lightMaterial,
	markMaterial,
	patchMaterial,
	printMaterial,
	solidMaterial,
	tableMaterial,
	type LightLook
} from './materials';
import { concat, merge, partsOf, type Merged, type Part } from './merge';
import { BOARD_PRINT } from './models/board';
import type { HoleSet, Piece } from './pieces';
import { boardPrintCanvas, chipNamesCanvas, carrierPrintCanvas, probePrintCanvas, holderPrintCanvas, labelCanvas, sheet } from './print';
import type { BoardScene } from './scene';
import { farthestFirst, type Vec3 } from './space';

/** The most device pixels drawn for one CSS pixel. */
const MAX_PIXEL_RATIO = 2;

/** What the last frame cost, for the budget and for a check that an idle board draws nothing. */
export interface StageInfo {
	/** Frames drawn since the stage was made. */
	frames: number;
	/** What the view was drawn with. The shadows are apart: they are drawn only when the board changes. */
	calls: number;
	triangles: number;
	textures: number;
	/** The current's dots in the view, two instanced draws: left out of `triangles`, which is the scene's. */
	dots: number;
	/** Times the shadows were drawn, and what the last time cost. */
	shadows: { frames: number; calls: number; triangles: number };
}

/** A round light, brightest at its middle and gone at its edge. */
function glowFace(): DataTexture {
	const size = 64;
	const data = new Uint8Array(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const d = Math.min(Math.hypot(x - (size - 1) / 2, y - (size - 1) / 2) / (size / 2), 1);
			const value = Math.round(255 * (1 - d * d) ** 3 * (0.35 + 0.65 * (1 - d) ** 2));
			data.set([value, value, value, 255], (y * size + x) * 4);
		}
	}
	const texture = new DataTexture(data, size, size);
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearFilter;
	texture.needsUpdate = true;
	return texture;
}

/** A piece the run moves, a button's cap, and the mesh it is drawn with. */
interface Moving {
	item: string;
	index: number;
	/** As the scene has it, and as it is drawn now. */
	piece: Piece;
	shown: Piece;
	mesh: Mesh;
	/** Its mesh is a painted face of it, and not its solid. */
	painted?: boolean;
}

/**
 * A lens the run lights or burns: an LED's whole body, or one of a board's
 * own lights. An LED's lens is three pieces drawn as one, and they always
 * change together, so the first says how all of them are.
 */
interface Lens {
	item: string;
	index: number;
	piece: Piece;
	shown: Piece;
	mesh: Mesh;
	material: MeshStandardMaterial;
	/** The light in it, drawn over it while it is lit. */
	light: Mesh;
	look: LightLook;
}

/** What one lens is drawn with: its plastic and the light in it. */
interface Glass {
	material: MeshStandardMaterial;
	shine: Material;
	look: LightLook;
}

/** A display the run shows something on: the face it is painted on, and which picture is there now. */
interface Shown {
	key: string;
	painter: Painter;
	texture: CanvasTexture;
	mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
}

/** The widest the print of lit keys is painted. */
const LIT_LIMIT = 1024;

/** How a named texture is painted, or null for a name that is not one. */
function painterOf(name: string): (() => HTMLCanvasElement) | null {
	if (name === BOARD_PRINT) return () => boardPrintCanvas();
	if (name === LABELS) return () => labelCanvas();
	if (name === CHIP_NAMES) return () => chipNamesCanvas();
	const holder = /^holder-print\/(.+)$/.exec(name);
	if (holder) return () => holderPrintCanvas(holder[1]);
	// One key of it is seen at a time, so it is not as fine.
	const lit = /^lit-print\/(.+)$/.exec(name);
	if (lit) return () => holderPrintCanvas(lit[1], LIT_LIMIT, true);
	if (name.startsWith(CARRIER_PRINT)) return () => carrierPrintCanvas(name.slice(CARRIER_PRINT.length));
	if (name.startsWith(PROBE_PRINT)) return () => probePrintCanvas(name.slice(PROBE_PRINT.length));
	return null;
}

/** Joined pieces as a geometry; the attributes a material does not read are left out. */
function geometryOf(merged: Merged, painted = false): BufferGeometry {
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(merged.position, 3));
	geometry.setAttribute('normal', new BufferAttribute(merged.normal, 3));
	geometry.setAttribute('color', new BufferAttribute(merged.color, 3));
	if (painted) geometry.setAttribute('uv', new BufferAttribute(merged.uv, 2));
	else geometry.setAttribute('finish', new BufferAttribute(merged.finish, 2));
	geometry.setIndex(new BufferAttribute(merged.index, 1));
	return geometry;
}

/** What an item of the scene is made into: its plain solids, and its painted faces by texture. */
interface Block {
	sign: string;
	solid: Merged | null;
	painted: Map<string, Merged>;
}

/** Pieces joined: their plain solids, and their painted faces by texture. */
function joined(pieces: readonly Piece[]): Omit<Block, 'sign'> {
	const solids: Part[] = [];
	const painted = new Map<string, Part[]>();
	for (const piece of pieces) {
		for (const part of partsOf(piece)) {
			const texture = part.painted && (piece.shape === 'quad' || piece.shape === 'extrude') ? piece.geometry.texture?.name : undefined;
			if (!texture) solids.push(part);
			else if (painted.has(texture)) painted.get(texture)!.push(part);
			else painted.set(texture, [part]);
		}
	}
	return {
		solid: solids.length > 0 ? merge(solids) : null,
		// The paint has its own colours: a marked face is a part of the way to the mark's.
		painted: new Map([...painted].map(([name, parts]) => [name, merge(parts, ({ piece }) => (piece.tint ? mixColour('#ffffff', piece.tint, TINT) : '#ffffff'))]))
	};
}

/** An item's pieces, joined. Its lenses, caps and patches of shadow are not in it: the stage draws those one by one. */
const blockOf = (item: BoardScene['items'][number], sign: string): Block => ({
	sign,
	...joined(item.pieces.filter((piece) => piece.role !== 'lens' && piece.role !== 'cap' && piece.material !== 'shadow'))
});

/** A piece as it is made, turned no way. */
const NOT_TURNED = [0, 0, 0, 1] as const;

/**
 * What is drawn when. First what is solid, nearest first: a print hides the
 * plastic just under it and the board hides the table, and what is hidden by
 * then costs nothing to shade. Then flat things on a face one after another,
 * then the current's dots, which light what is behind them, then what is
 * clear: the glows, and over them each lens and the light in it,
 * by `orderLenses`. A glow drawn after its own lens cuts it where the two meet.
 */
const ORDER = { print: -2, solid: -1, table: 0, patch: 1, label: 2, hole: 3, dots: 3.5, glow: 4, lens: 5 };

export class Stage {
	readonly renderer: WebGLRenderer;
	readonly info: StageInfo = { frames: 0, calls: 0, triangles: 0, textures: 0, dots: 0, shadows: { frames: 0, calls: 0, triangles: 0 } };
	/** Called after each frame, with what it cost. */
	onFrame: ((info: StageInfo) => void) | null = null;

	readonly canvas: HTMLCanvasElement;
	/** Whether the print is in its own font: `repaint` is called once that has come. */
	inFont = false;
	private readonly scene = new Scene();
	private readonly camera = new PerspectiveCamera((FIELD_OF_VIEW * 180) / Math.PI, 1, 1, 10000);
	/** The camera of the inset above a finger: straight down, and flat, so a hole is where it is under it. */
	private readonly looking = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
	/** The magnified view being drawn, if a finger is dragging an end. */
	private inset: { at: Vec3; box: InsetBox } | null = null;
	/** The size of the frame in CSS pixels. */
	private view = { width: 1, height: 1 };
	private readonly key = keyLight();
	private room: WebGLRenderTarget;
	/** Everything made from the board; emptied and made again when the board changes. */
	private readonly content = new Group();
	/** What `content` owns and must free. */
	private owned: Array<{ dispose(): void }> = [];
	private readonly textures = new Map<string, CanvasTexture>();
	private readonly prints = new Map<string, MeshStandardMaterial>();
	private readonly solid = solidMaterial();
	private readonly mark = markMaterial();
	private readonly patch = patchMaterial();
	private readonly hole = holeMaterial();
	private readonly table = tableMaterial();
	private readonly ground: Mesh;
	/** The holes as they are drawn, for the marks that recolour them. */
	private holes: { keys: string[]; ink: InstancedBufferAttribute } | null = null;
	/** What the editor marks: frames, drawn over the board, and the holes in another colour. */
	private readonly marks = new Group();
	private markOwned: Array<{ dispose(): void }> = [];
	/** What is held in the hand while an edit is under way: drawn lit, as the board's own parts are. */
	private readonly ghost = new Group();
	private ghostOwned: Array<{ dispose(): void }> = [];
	private marked: { pieces: readonly Piece[]; holes: ReadonlyMap<string, string> } = { pieces: [], holes: new Map() };
	/** Whether any hole is in a colour that is not its own. */
	private tinted = false;
	/**
	 * What each item of the scene was made into, by item, with the signature of
	 * the pieces it was made from. An edit changes a few items: the rest are not
	 * tessellated again, only joined.
	 */
	private blocks = new Map<string, Block>();
	/** What the scene drawn was made of, to tell a scene that is the same. */
	private sceneKey = '';
	/** What a run changes: the caps it moves, the lenses it lights. */
	private moving: Moving[] = [];
	private lenses: Lens[] = [];
	/**
	 * The materials of the lenses, clear and not, kept from one board to the
	 * next: a shader goes with the last material that has it, and compiling it
	 * again takes longer than all the rest of a new board.
	 */
	private readonly glass: Record<'clear' | 'milky', Glass[]> = { clear: [], milky: [] };
	/** What the run shows besides: the holes it tints, its glows, and what it draws over the board. */
	private liveHoles: ReadonlyMap<string, string> = new Map();
	private readonly lights = new Group();
	private readonly extras = new Group();
	private extrasOwned: Array<{ dispose(): void }> = [];
	private extrasKey = '';
	private glow: DataTexture | null = null;
	private readonly screens = new Map<string, Shown>();
	private readonly flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
	private readonly sprites: Sprite[] = [];
	private readonly pools: Mesh[] = [];
	private queued = 0;
	private disposed = false;
	/** The dots that show current, one shape drawn as many times as there are. */
	private dots: Dots | null = null;

	constructor(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
		this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
		this.renderer.toneMapping = NeutralToneMapping;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = PCFShadowMap;
		// The shadows stay as they are while only the camera moves.
		this.renderer.shadowMap.autoUpdate = false;
		this.camera.matrixAutoUpdate = false;
		this.room = roomLight(this.renderer);
		this.scene.environment = this.room.texture;
		this.scene.environmentIntensity = 0.52;
		this.ground = new Mesh(this.flat, this.table.material);
		this.ground.receiveShadow = true;
		this.ground.frustumCulled = false;
		this.ground.renderOrder = ORDER.table;
		this.ground.visible = false;
		this.ground.onBeforeRender = this.afterShadows;
		this.scene.add(this.key, this.key.target, this.ground, this.content, this.ghost, this.marks, this.extras, this.lights);
		// What was rendered once, and not from the scene, has to be rendered again. After three.js's own listener, before the page's.
		canvas.addEventListener('webglcontextrestored', this.relight);
	}

	/** What of the frame being drawn went on its shadows; null until the view itself is begun. */
	private spent: { calls: number; triangles: number } | null = null;

	/** On each solid mesh. The first of them to be drawn comes right after the shadows: what has been counted by then is theirs. */
	private readonly afterShadows = () => {
		if (this.spent) return;
		const { calls, triangles } = this.renderer.info.render;
		this.spent = { calls, triangles };
		if (calls > 0) this.info.shadows = { frames: this.info.shadows.frames + 1, calls, triangles };
	};

	private readonly relight = () => {
		this.room.dispose();
		this.room = roomLight(this.renderer);
		this.scene.environment = this.room.texture;
		this.renderer.shadowMap.needsUpdate = true;
	};

	/** The colour of the page, which the table fades into. */
	setBackground(colour: string): void {
		this.renderer.setClearColor(new Color(colour), 1);
		this.table.material.color.set(colour);
		this.invalidate();
	}

	/** The view has this size now. It clears the canvas: `drawNow` before the frame ends, or an empty one is shown. */
	resize(width: number, height: number, pixelRatio: number): void {
		if (width <= 0 || height <= 0) return;
		this.renderer.setPixelRatio(Math.min(pixelRatio, MAX_PIXEL_RATIO));
		this.renderer.setSize(width, height, false);
		this.view = { width, height };
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this.invalidate();
	}

	/** Put the camera where the rig says, `distance` from what it looks at. */
	setCamera(frame: Frame, distance: number): void {
		const { eye, right, up, back } = frame;
		this.camera.matrix
			.makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back))
			.setPosition(eye[0], eye[1], eye[2]);
		this.camera.matrixWorldNeedsUpdate = true;
		// Near and far follow the distance, so the depth buffer is spent where the board is.
		this.camera.near = Math.max(distance / 50, 1);
		this.camera.far = distance * 12 + 4000;
		this.camera.updateProjectionMatrix();
		this.invalidate();
	}

	/**
	 * Draw this board from now on. A scene the same as the one drawn is not
	 * drawn again, unless `force`: after a lost context, say.
	 */
	setScene(scene: BoardScene, force = false): void {
		const signs = scene.items.map((item) => JSON.stringify(item.pieces));
		const key = [scene.items.map((item, i) => `${item.id}\n${signs[i]}`).join('\n'), JSON.stringify(scene.holes), JSON.stringify(scene.table), JSON.stringify(scene.bounds)].join('\n');
		if (!force && key === this.sceneKey) return;
		this.sceneKey = key;
		this.clear();
		const patches: Piece[] = [];
		const solids: Merged[] = [];
		const painted = new Map<string, Merged[]>();
		const kept = new Map<string, Block>();
		scene.items.forEach((item, at) => {
			const block = this.blocks.get(item.id)?.sign === signs[at] ? this.blocks.get(item.id)! : blockOf(item, signs[at]);
			kept.set(item.id, block);
			if (block.solid) solids.push(block.solid);
			for (const [name, merged] of block.painted) {
				if (painted.has(name)) painted.get(name)!.push(merged);
				else painted.set(name, [merged]);
			}
		});
		this.blocks = kept;
		for (const item of scene.items) {
			const body = item.pieces.filter((piece) => piece.role === 'lens' && !piece.light);
			item.pieces.forEach((piece, index) => {
				if (piece.role === 'lens') {
					if (piece.light) this.addLens(item.id, index, [piece]);
					else if (piece === body[0]) this.addLens(item.id, index, body);
					return;
				}
				if (piece.role === 'cap') {
					const { solid, painted: faces } = joined([piece]);
					if (solid) {
						const mesh = this.add(geometryOf(solid), this.solid);
						mesh.castShadow = mesh.receiveShadow = true;
						this.moving.push({ item: item.id, index, piece, shown: piece, mesh });
					}
					for (const [name, face] of faces) {
						const mesh = this.add(geometryOf(face, true), this.print(name));
						mesh.receiveShadow = true;
						this.moving.push({ item: item.id, index, piece, shown: piece, mesh, painted: true });
					}
					return;
				}
				if (piece.material === 'shadow') {
					patches.push(piece);
					return;
				}
			});
		}
		if (solids.length > 0) {
			const mesh = this.add(geometryOf(concat(solids)), this.solid);
			mesh.castShadow = mesh.receiveShadow = true;
			mesh.renderOrder = ORDER.solid;
			mesh.onBeforeRender = this.afterShadows;
		}
		for (const [name, blocks] of painted) {
			const mesh = this.add(geometryOf(concat(blocks), true), this.print(name));
			mesh.receiveShadow = true;
			mesh.renderOrder = isPrintOnly(name) ? ORDER.label : ORDER.print;
			mesh.onBeforeRender = this.afterShadows;
		}
		this.dropPrints(new Set(painted.keys()));
		if (patches.length > 0) this.addPatches(patches);
		this.addHoles(scene.holes);
		this.layTable(scene);
		this.renderer.shadowMap.needsUpdate = true;
		// The holes are new, in their own colour: what was marked is marked again.
		this.tinted = false;
		this.drawMarks();
		this.invalidate();
	}

	/**
	 * Mark the board: `pieces` are drawn over it, and each hole in `holes`, by
	 * `holeKey`, takes the colour given. The board itself is not made again.
	 */
	setMarks(pieces: readonly Piece[], holes: ReadonlyMap<string, string>): void {
		this.marked = { pieces, holes };
		this.drawMarks();
		this.invalidate();
	}

	/**
	 * Draw `pieces` over the board, each as it is: the part or the jumper in the
	 * hand, lifted from where it will land. A few pieces, made again at each
	 * change; the board is not.
	 */
	setGhost(pieces: readonly Piece[]): void {
		this.ghost.clear();
		for (const thing of this.ghostOwned) thing.dispose();
		this.ghostOwned = [];
		// A patch of shadow is a flat black face as a solid: the part is lifted, and its shadow is not where it was.
		const { solid, painted } = joined(pieces.filter((piece) => piece.material !== 'shadow'));
		const add = (geometry: BufferGeometry, material: Material, order: number) => {
			this.ghostOwned.push(geometry);
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			mesh.renderOrder = order;
			this.ghost.add(mesh);
		};
		if (solid) add(geometryOf(solid), this.solid, ORDER.solid);
		for (const [name, merged] of painted) add(geometryOf(merged, true), this.print(name), isPrintOnly(name) ? ORDER.label : ORDER.print);
		this.invalidate();
	}

	/**
	 * Draw the board again from straight above `at`, a point of the scene, into
	 * `box`, a square of the view. Null stops. It is a second frame, not a second
	 * scene: nothing is made again.
	 */
	setInset(inset: { at: Vec3; box: InsetBox } | null): void {
		this.inset = inset;
		this.invalidate();
	}

	/**
	 * Show a run at one instant, or with null no run: the lenses and caps it
	 * changes, the holes it tints, its glows. Nothing of the board is made
	 * again; what was drawn is changed where it is.
	 */
	setLive(look: LiveLook | null): void {
		for (const part of this.moving) {
			const piece = look?.pieces.get(part.item)?.get(part.index) ?? part.piece;
			if (piece === part.shown) continue;
			part.shown = piece;
			const { mesh } = part;
			// A key that is lit has another print.
			if (part.painted && (piece.shape === 'extrude' || piece.shape === 'quad') && piece.geometry.texture) mesh.material = this.print(piece.geometry.texture.name);
			// Its vertices are where the scene has it: it is moved by how far it is from there.
			const [from, to] = [part.piece.at.position, piece.at.position];
			const turn = new Quaternion(...(piece.at.quaternion ?? NOT_TURNED)).multiply(new Quaternion(...(part.piece.at.quaternion ?? NOT_TURNED)).invert());
			const place = new Vector3(...to).sub(new Vector3(...from).applyQuaternion(turn));
			// The run hands over a new piece each frame: only one that went somewhere needs the shadows again.
			if (mesh.position.equals(place) && mesh.quaternion.equals(turn)) continue;
			mesh.position.copy(place);
			mesh.quaternion.copy(turn);
			this.renderer.shadowMap.needsUpdate = true;
		}
		for (const lens of this.lenses) {
			const piece = look?.pieces.get(lens.item)?.get(lens.index) ?? lens.piece;
			if (piece === lens.shown) continue;
			lens.shown = piece;
			lens.material.color.set(piece.colour);
			const [r, g, b] = piece.emissive ?? [0, 0, 0];
			const most = Math.max(r, g, b);
			lens.light.visible = most > 0;
			if (most === 0) continue;
			lens.look.hue.setRGB(r / most, g / most, b / most, SRGBColorSpace);
			lens.look.level.value = most / LENS_GAIN;
		}

		this.liveHoles = look?.holes ?? new Map();
		this.paintHoles();

		const glows = look?.glows ?? [];
		const facing = glows.filter((glow) => !glow.flat);
		const lying = glows.filter((glow) => glow.flat);
		facing.forEach((glow, i) => this.aim(this.sprite(i), glow));
		lying.forEach((glow, i) => this.aim(this.pool(i), glow));
		this.sprites.forEach((sprite, i) => (sprite.visible = i < facing.length));
		this.pools.forEach((pool, i) => (pool.visible = i < lying.length));

		this.showScreens(look?.screens ?? []);

		const extras = look?.extras ?? [];
		const key = extras.map((piece) => `${piece.shape}:${piece.light ?? ''}:${piece.colour}:${piece.at.position.join(',')}:${piece.shape === 'tube' ? piece.geometry.path[0].join(',') : ''}`).join('|');
		if (key !== this.extrasKey) {
			this.extrasKey = key;
			this.extras.clear();
			for (const thing of this.extrasOwned) thing.dispose();
			this.extrasOwned = [];
			this.addMarks(extras, this.extras, this.extrasOwned);
		}
		this.invalidate();
	}

	/**
	 * The colour of one pixel of the frame last drawn, at a point of the view
	 * in CSS pixels: red, green and blue, 0 to 255. Only right after a frame,
	 * in the same task: the buffer is not kept. For a check that a lens is lit.
	 */
	pixel(x: number, y: number): [number, number, number] {
		const gl = this.renderer.getContext();
		const ratio = this.renderer.getPixelRatio();
		const out = new Uint8Array(4);
		gl.readPixels(Math.round(x * ratio), gl.drawingBufferHeight - 1 - Math.round(y * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
		return [out[0], out[1], out[2]];
	}

	/** Each display's picture on its glass, painted again only when it is another. */
	private showScreens(screens: readonly Screen[]): void {
		for (const [id, shown] of this.screens) if (!screens.some((screen) => screen.id === id)) this.dropScreen(id, shown);
		for (const { id, at, width, depth, over, key, paint } of screens) {
			let shown = this.screens.get(id);
			if (!shown) {
				const { canvas, painter } = sheet(over);
				const texture = new CanvasTexture(canvas);
				texture.colorSpace = SRGBColorSpace;
				texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
				// Its own light, as it is painted: not toned with what the room lights.
				const mesh = new Mesh(this.flat, new MeshBasicMaterial({ map: texture, toneMapped: false }));
				mesh.position.set(...at);
				mesh.scale.set(width, 1, depth);
				this.lights.add(mesh);
				this.screens.set(id, (shown = { key: '', painter, texture, mesh }));
			}
			if (shown.key === key) continue;
			shown.key = key;
			paint(shown.painter);
			shown.texture.needsUpdate = true;
		}
	}

	private dropScreen(id: string, { mesh, texture }: Shown): void {
		this.lights.remove(mesh);
		mesh.material.dispose();
		texture.dispose();
		this.screens.delete(id);
	}

	/** The glow at a place in the list that faces the camera, made the first time it is asked for. */
	private sprite(i: number): Sprite {
		while (this.sprites.length <= i) {
			const sprite = new Sprite(glowMaterial(new SpriteMaterial(), (this.glow ??= glowFace()), false));
			sprite.renderOrder = ORDER.glow;
			this.sprites.push(sprite);
			this.lights.add(sprite);
		}
		return this.sprites[i];
	}

	/** The same for one that lies flat. */
	private pool(i: number): Mesh {
		while (this.pools.length <= i) {
			const pool = new Mesh(this.flat, glowMaterial(new MeshBasicMaterial(), (this.glow ??= glowFace()), true));
			pool.renderOrder = ORDER.patch;
			this.pools.push(pool);
			this.lights.add(pool);
		}
		return this.pools[i];
	}

	private aim(target: Sprite | Mesh, glow: Glow): void {
		target.position.set(...glow.at);
		const size = 2 * glow.radius;
		if (target instanceof Sprite) target.scale.set(size, size, 1);
		else target.scale.set(size, 1, size);
		const material = target.material as SpriteMaterial | MeshBasicMaterial;
		material.color.setRGB(glow.rgb[0] / 255, glow.rgb[1] / 255, glow.rgb[2] / 255, SRGBColorSpace);
		material.opacity = glow.alpha;
	}

	private drawMarks(): void {
		this.marks.clear();
		for (const thing of this.markOwned) thing.dispose();
		this.markOwned = [];
		this.addMarks(this.marked.pieces, this.marks, this.markOwned);
		this.paintHoles();
	}

	private addMarks(pieces: readonly Piece[], into: Group, owned: Array<{ dispose(): void }>): void {
		if (pieces.length === 0) return;
		const geometry = geometryOf(merge(pieces.flatMap(partsOf)));
		owned.push(geometry);
		const mesh = new Mesh(geometry, this.mark);
		mesh.frustumCulled = false;
		into.add(mesh);
	}

	/** Each hole in the colour it is marked with, else the one the run tints it, else its own. */
	private paintHoles(): void {
		const marked = this.marked.holes;
		const live = this.liveHoles;
		if (!this.holes || (marked.size === 0 && live.size === 0 && !this.tinted)) return;
		this.inkHoles((key) => marked.get(key) ?? live.get(key));
		this.tinted = marked.size > 0 || live.size > 0;
	}

	private inkHoles(tint: (key: string) => string | undefined): void {
		if (!this.holes) return;
		const { keys, ink } = this.holes;
		const own = new Color(BOARD_COLOURS.hole);
		const inks = new Map<string, Color>();
		keys.forEach((key, i) => {
			const name = tint(key);
			let colour = own;
			if (name) {
				colour = inks.get(name) ?? new Color(name);
				inks.set(name, colour);
			}
			ink.setXYZW(i, colour.r, colour.g, colour.b, name ? 1 : 0);
		});
		ink.needsUpdate = true;
	}

	/** Paint the named textures again: the font they are printed in has arrived. */
	repaint(): void {
		this.inFont = true;
		for (const [name, texture] of this.textures) {
			const paint = painterOf(name);
			if (!paint) continue;
			texture.image = paint();
			texture.needsUpdate = true;
		}
		this.invalidate();
	}

	/** Put the current's dots where they are now: `DOT_VALUES` numbers for each, one after another. */
	setDots(places: readonly number[]): void {
		const count = places.length / DOT_VALUES;
		if (!this.dots && count === 0) return;
		if (!this.dots || this.dots.room < count) {
			if (this.dots) {
				this.scene.remove(this.dots.group);
				this.dots.dispose();
			}
			this.dots = new Dots(Math.max(256, 2 * count), ORDER.dots);
			this.scene.add(this.dots.group);
		}
		this.dots.set(places);
		this.invalidate();
	}

	/** Ask for one frame, on the next animation frame. There is no loop: an idle board draws nothing. */
	invalidate(): void {
		if (this.queued || this.disposed) return;
		this.queued = requestAnimationFrame(() => {
			this.queued = 0;
			this.render();
		});
	}

	/** Draw at once what waits for the next frame. */
	drawNow(): void {
		if (!this.queued) return;
		cancelAnimationFrame(this.queued);
		this.queued = 0;
		this.render();
	}

	/**
	 * The far lenses first, each with its light. A lens takes what is behind it
	 * from the frame and hides what is drawn after, so another LED has to be
	 * there by then. three.js cannot tell which is far: their meshes all stand
	 * at the scene's origin.
	 */
	private orderLenses(): void {
		const { elements } = this.camera.matrix;
		const dies = this.lenses.map(({ look: { die } }) => [die.x, die.y, die.z] as const);
		farthestFirst(dies, [elements[12], elements[13], elements[14]]).forEach((at, i) => {
			const { mesh, light } = this.lenses[at];
			mesh.renderOrder = ORDER.lens + i / dies.length;
			light.renderOrder = ORDER.lens + (i + 0.5) / dies.length;
		});
	}

	/** Draw a frame now. */
	render(): void {
		if (this.disposed) return;
		this.orderLenses();
		this.spent = null;
		this.renderer.render(this.scene, this.camera);
		const { render, memory } = this.renderer.info;
		this.info.frames += 1;
		const { calls, triangles } = this.spent ?? { calls: 0, triangles: 0 };
		this.info.calls = render.calls - calls;
		this.info.dots = this.dots?.count ?? 0;
		this.info.triangles = render.triangles - triangles - DOT_TRIANGLES * this.info.dots;
		this.info.textures = memory.textures;
		// After the counts are taken: a second render starts them again.
		if (this.inset) this.renderInset(this.inset);
		this.onFrame?.(this.info);
	}

	/** The inset: the same scene from straight above, into a square of the frame, over what is drawn there. */
	private renderInset({ at, box }: { at: Vec3; box: InsetBox }): void {
		const half = insetHalfExtent(box);
		const looking = this.looking;
		looking.left = -half;
		looking.right = half;
		looking.top = half;
		looking.bottom = -half;
		looking.updateProjectionMatrix();
		looking.position.set(at[0], 2000, at[2]);
		// What is up the screen stays up it, so the holes are where the eye has them.
		const { elements } = this.camera.matrix;
		const up = new Vector3(elements[4], 0, elements[6]);
		if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
		looking.up.copy(up.normalize());
		looking.lookAt(at[0], 0, at[2]);
		looking.updateMatrixWorld();
		const { renderer } = this;
		const { width, height } = this.view;
		renderer.setScissorTest(true);
		renderer.setViewport(box.x, height - box.y - box.size, box.size, box.size);
		renderer.setScissor(box.x, height - box.y - box.size, box.size, box.size);
		renderer.render(this.scene, looking);
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, width, height);
	}

	/** Whether the browser has taken the context away. */
	get lost(): boolean {
		return this.renderer.getContext().isContextLost();
	}

	/** Draw nothing more until it is asked for again. */
	rest(): void {
		cancelAnimationFrame(this.queued);
		this.queued = 0;
		this.onFrame = null;
	}

	/** Free everything and give the context back: a browser allows about sixteen. */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		cancelAnimationFrame(this.queued);
		this.canvas.removeEventListener('webglcontextrestored', this.relight);
		this.clear();
		for (const texture of this.textures.values()) texture.dispose();
		for (const material of [...this.prints.values(), this.solid, this.mark, this.patch, this.hole, this.table.material]) material.dispose();
		for (const { material, shine } of [...this.glass.clear, ...this.glass.milky]) {
			material.dispose();
			shine.dispose();
		}
		this.flat.dispose();
		this.dots?.dispose();
		this.glow?.dispose();
		for (const glow of [...this.sprites, ...this.pools]) (glow.material as Material).dispose();
		this.room.dispose();
		this.key.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
	}

	private clear(): void {
		this.content.clear();
		this.marks.clear();
		this.ghost.clear();
		for (const thing of [...this.owned, ...this.markOwned, ...this.ghostOwned]) thing.dispose();
		this.owned = [];
		this.markOwned = [];
		this.ghostOwned = [];
		this.holes = null;
		// The run is shown on what is drawn: with that gone it is shown on nothing until it is given again.
		this.moving = [];
		this.lenses = [];
		this.liveHoles = new Map();
		this.extras.clear();
		for (const thing of this.extrasOwned) thing.dispose();
		this.extrasOwned = [];
		this.extrasKey = '';
		for (const glow of [...this.sprites, ...this.pools]) glow.visible = false;
		for (const [id, shown] of this.screens) this.dropScreen(id, shown);
	}

	/** A mesh of the board, freed with it. It is never far enough out of view to be worth asking. */
	private add(geometry: BufferGeometry, material: Material): Mesh {
		this.owned.push(geometry);
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		this.content.add(mesh);
		return mesh;
	}

	private print(name: string): MeshStandardMaterial {
		let material = this.prints.get(name);
		if (material) return material;
		const paint = painterOf(name);
		if (!paint) throw new Error(`no texture named ${name}`);
		const texture = new CanvasTexture(paint());
		texture.colorSpace = SRGBColorSpace;
		texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
		this.textures.set(name, texture);
		material = printMaterial(texture, isPrintOnly(name));
		this.prints.set(name, material);
		return material;
	}

	/** Free the prints of carriers and probes that are gone: each value and each name is another. */
	private dropPrints(used: ReadonlySet<string>): void {
		for (const [name, material] of this.prints) {
			if (!(name.startsWith(CARRIER_PRINT) || name.startsWith(PROBE_PRINT)) || used.has(name)) continue;
			this.textures.get(name)?.dispose();
			material.dispose();
			this.textures.delete(name);
			this.prints.delete(name);
		}
	}

	/** The next material no lens of this board has yet. */
	private glassFor(clear: boolean): Glass {
		const all = this.glass[clear ? 'clear' : 'milky'];
		const taken = this.lenses.filter((lens) => all.some(({ material }) => material === lens.material)).length;
		if (taken < all.length) return all[taken];
		const look: LightLook = { die: new Vector3(), reach: { value: 1 }, hue: new Color(), level: { value: 0 } };
		const glass = { material: lensMaterial('#ffffff', clear), shine: lightMaterial(look), look };
		all.push(glass);
		return glass;
	}

	/** A lens as a mesh of its own with a material of its own, and the light in it, unlit. */
	private addLens(item: string, index: number, pieces: readonly Piece[]): void {
		const [piece] = pieces;
		const geometry = geometryOf(merge(pieces.flatMap(partsOf)));
		const { material, shine, look } = this.glassFor(piece.clear ?? false);
		material.color.set(piece.colour);
		// Lit from its die: under the middle of an LED's dome, or in the middle of a small light.
		const dome = pieces.find((p) => p.shape === 'sphere');
		const [x, y, z] = (dome ?? piece).at.position;
		const radius = dome?.shape === 'sphere' ? dome.geometry.radius : piece.shape === 'box' ? piece.geometry.size[0] / 2 : 1;
		look.die.set(x, dome ? y - 0.4 * radius : y, z);
		look.reach.value = radius;
		const mesh = this.add(geometry, material);
		const light = this.add(geometry, shine);
		light.visible = false;
		this.lenses.push({ item, index, piece, shown: piece, mesh, material, light, look });
	}

	/** Every soft patch of shadow, in one mesh: each vertex says where it is in its own patch. */
	private addPatches(patches: readonly Piece[]): void {
		const merged = merge(patches.flatMap(partsOf));
		const where = new Float32Array((merged.position.length / 3) * 4);
		patches.forEach((piece, i) => {
			if (piece.shape !== 'quad') return;
			const { width, depth, soft = 0 } = piece.geometry;
			const start = [Math.max(1 - (2 * soft) / width, 0), Math.max(1 - (2 * soft) / depth, 0)];
			// The corners in the order a flat face has them.
			[[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, z], corner) => where.set([x, z, ...start], 16 * i + 4 * corner));
		});
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(merged.position, 3));
		geometry.setAttribute('patchAt', new BufferAttribute(where, 4));
		geometry.setIndex(new BufferAttribute(merged.index, 1));
		this.add(geometry, this.patch).renderOrder = ORDER.patch;
	}

	private addHoles(sets: readonly HoleSet[]): void {
		const keys = sets.flatMap((set) => set.keys);
		if (keys.length === 0) return;
		const { geometry, place, ink } = holeGeometry(keys.length);
		let i = 0;
		for (const set of sets) for (const [x, y, z] of set.points) place.setXYZW(i++, x, y, z, set.size);
		this.holes = { keys, ink };
		this.inkHoles(() => undefined);
		this.add(geometry, this.hole).renderOrder = ORDER.hole;
	}

	private layTable({ table, bounds }: BoardScene): void {
		this.ground.visible = table !== null && table.shape === 'quad';
		if (table?.shape !== 'quad' || !bounds) return;
		const { width, depth } = table.geometry;
		this.ground.position.set(...table.at.position);
		this.ground.scale.set(width, 1, depth);
		this.table.pool.set(table.colour);
		this.table.half.value = width / 2;
		this.table.middle.set(...table.at.position);
		aimKey(this.key, bounds);
	}
}
