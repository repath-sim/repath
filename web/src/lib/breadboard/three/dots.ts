/**
 * The current's dots in 3D: each a pulse of light that runs along the wire it
 * is in, a round bright head with a tail that thins out behind it, so that a
 * still picture says which way it goes. More current is a larger head, a
 * whiter one, and a wider glow round it.
 *
 * It is a solid thing round its wire, bent as the wire is, and as deep in the
 * scene: what is in front of the wire is in front of it, from any side. Its
 * head is never under a least size on the screen, and has a rim about a pixel
 * wide and dark, for the pale wires and the white board. It is light, so the
 * lamps do not light it and it takes no tone mapping. All are two draws: the
 * glows, then the pulses.
 */

import {
	BufferAttribute,
	DynamicDrawUsage,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector4,
	type WebGLRenderer
} from 'three';

/**
 * The numbers `set` takes for each: its head, the middle of its tail and the
 * tail's end, then the radius of its wire, how strong its current is, and how
 * much of it there is to see, the last two from 0 to 1.
 */
export const DOT_VALUES = 12;

const SIDES = 12;
/** The rings of a pulse, front to back: how far ahead of the head's middle, in radii of it, or how far along the tail. */
const NOSE = [1, 0.92, 0.7, 0.38, 0];
const TAIL = [0.12, 0.28, 0.5, 0.75, 1];

/** Of a pulse and its glow. */
export const DOT_TRIANGLES = 2 * SIDES * (NOSE.length + TAIL.length - 1) + 2;

/** How thick a head is, by the strength of its current: in radii of its wire, and at the least in pixels of the page. */
const SHARED = /* glsl */ `
attribute vec3 head;
attribute vec3 look;
uniform float viewHeight;

/** What one pixel of the page is, as far from the camera as a point in its view. The magnifier has no perspective. */
float pixelAt(vec3 seen) {
	return 2.0 * (projectionMatrix[2][3] == 0.0 ? 1.0 : -seen.z) / (projectionMatrix[1][1] * viewHeight);
}

float girthOf(float pixel) {
	// A bare lead is a third of a jumper: a pulse on it is not that thin.
	return max(max(look.x, 2.4) * (1.35 + 0.45 * look.y), (2.9 + 0.8 * look.y) * pixel);
}
`;

const VERTEX = /* glsl */ `
${SHARED}
attribute vec3 middle;
attribute vec3 tail;
varying vec3 vFace;
varying vec3 vSight;
varying float vBack;
varying float vStrength;
varying float vShown;
varying float vRim;

void main() {
	float pixel = pixelAt((modelViewMatrix * vec4(head, 1.0)).xyz);
	float girth = girthOf(pixel);
	float ahead = position.x;
	float back = position.y;

	// The curve through the three points, and which way it goes here, from the head to the tail.
	vec3 a = 4.0 * middle - 3.0 * head - tail;
	vec3 b = 2.0 * (head - 2.0 * middle + tail);
	vec3 way = a + 2.0 * back * b;
	float size = length(way);
	way = size > 1e-3 ? way / size : vec3(0.0, 1.0, 0.0);
	vec3 side = normalize(cross(way, abs(way.y) > 0.8 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
	vec3 out_ = cos(position.z) * side + sin(position.z) * cross(way, side);

	float round_ = sqrt(max(1.0 - ahead * ahead, 0.0));
	// The tail thins out to a skin on the wire.
	float skin = min(max(1.1 * look.x, look.x + 0.35 * pixel), girth);
	float radius = back > 0.0 ? mix(girth, skin, smoothstep(0.0, 1.0, pow(back, 0.75))) : girth * round_;
	// A tail that is short, as the current turns, still closes the back of the head.
	float stub = back * max(girth - distance(head, tail), 0.0);
	vec3 place = head + back * a + back * back * b + way * (stub - girth * ahead) + out_ * radius;
	vec3 face = ahead > 0.0 ? out_ * round_ - way * ahead : out_ + way * 0.25 * (1.0 - back);

	vec4 seen = modelViewMatrix * vec4(place, 1.0);
	vFace = (modelViewMatrix * vec4(face, 0.0)).xyz;
	vSight = projectionMatrix[2][3] == 0.0 ? vec3(0.0, 0.0, 1.0) : -seen.xyz;
	vBack = back;
	vStrength = look.y;
	vShown = look.z;
	vRim = clamp(0.8 * pixel / girth, 0.05, 0.28);
	gl_Position = projectionMatrix * seen;
	// Its depth is taken half a wire's radius nearer: a tail is a skin on its own wire, and where that bends hard would be in and out of it.
	vec4 nearer = projectionMatrix * vec4(seen.xyz + normalize(vSight) * 0.5 * look.x, 1.0);
	gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vFace;
varying vec3 vSight;
varying float vBack;
varying float vStrength;
varying float vShown;
varying float vRim;

const vec3 RIM = vec3(0.16, 0.035, 0.0);
const vec3 AMBER = vec3(1.0, 0.3, 0.0);
const vec3 YELLOW = vec3(1.0, 0.66, 0.02);
const vec3 WHITE = vec3(1.0, 0.93, 0.55);

void main() {
	vec3 face = normalize(vFace);
	float facing = clamp(dot(face, normalize(vSight)), 0.0, 1.0);
	// How far from the middle of it as it is seen, and a little more where it faces away from the key light.
	float off = sqrt(1.0 - facing * facing);
	vec3 key = normalize((viewMatrix * vec4(-0.5, 1.0, 0.42, 0.0)).xyz);
	float dim = 0.5 - 0.5 * dot(face, key);
	vec3 colour = mix(AMBER, YELLOW, smoothstep(1.1, 0.6, off + 0.25 * dim));
	colour = mix(colour, WHITE, smoothstep(0.75, 0.1, off + 0.12 * dim) * (0.5 + 0.5 * vStrength));
	float cooled = smoothstep(0.0, 0.55, vBack);
	colour = mix(colour, AMBER, cooled);
	colour = mix(colour, RIM, smoothstep(1.0 - 1.75 * vRim, 1.0 - 0.4 * vRim, off) * (1.0 - 0.5 * cooled));
	float left = pow(1.0 - vBack, 1.2) * mix(1.0, 0.75 + 0.25 * vStrength, smoothstep(0.0, 0.2, vBack));
	gl_FragColor = vec4(colour, left * vShown);
	#include <colorspace_fragment>
}
`;

const GLOW_VERTEX = /* glsl */ `
${SHARED}
varying vec2 vAt;
varying float vBright;

void main() {
	vec4 seen = modelViewMatrix * vec4(head, 1.0);
	seen.xy += position.xy * girthOf(pixelAt(seen.xyz)) * (2.0 + 1.2 * look.y);
	vAt = position.xy;
	vBright = (0.12 + 0.48 * look.y) * look.z;
	gl_Position = projectionMatrix * seen;
}
`;

/** Laid over what is behind it and not added to it: added, it is not seen on a white board. */
const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying float vBright;

void main() {
	float left = 1.0 - min(length(vAt), 1.0);
	gl_FragColor = vec4(1.0, 0.5, 0.03, vBright * left * left);
	#include <colorspace_fragment>
}
`;

/** One pulse: its rings, each point as how far ahead, how far back, and the angle round. */
function pulseShape(): { place: Float32Array; index: number[] } {
	const rings = [...NOSE.map((ahead) => [ahead, 0]), ...TAIL.map((back) => [0, back])];
	const place = rings.flatMap(([ahead, back]) => Array.from({ length: SIDES }, (_, k) => [ahead, back, (k / SIDES) * 2 * Math.PI]).flat());
	const index: number[] = [];
	for (let i = 1; i < rings.length; i++) {
		for (let k = 0; k < SIDES; k++) {
			const [a, b] = [(i - 1) * SIDES + k, (i - 1) * SIDES + ((k + 1) % SIDES)];
			index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
		}
	}
	return { place: new Float32Array(place), index };
}

export class Dots {
	/** The glows and the pulses, to be put in the scene. */
	readonly group = new Group();
	readonly room: number;
	private readonly values: InstancedInterleavedBuffer;
	private readonly meshes: Array<Mesh<InstancedBufferGeometry, ShaderMaterial>>;

	/** `order` is where among what is drawn they come: after what is opaque, before what is seen through. */
	constructor(room: number, order: number) {
		this.room = room;
		this.values = new InstancedInterleavedBuffer(new Float32Array(DOT_VALUES * room), DOT_VALUES);
		this.values.setUsage(DynamicDrawUsage);
		const uniforms = { viewHeight: { value: 1 } };
		const view = new Vector4();
		const make = (place: Float32Array, index: number[], vertexShader: string, fragmentShader: string, depthWrite: boolean) => {
			const geometry = new InstancedBufferGeometry();
			geometry.setAttribute('position', new BufferAttribute(place, 3));
			geometry.setIndex(index);
			['head', 'middle', 'tail', 'look'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.values, 3, 3 * i)));
			geometry.instanceCount = 0;
			const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite });
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			// The view is the canvas, or the magnifier's corner of it.
			mesh.onBeforeRender = (renderer: WebGLRenderer) => {
				uniforms.viewHeight.value = renderer.getCurrentViewport(view).w / renderer.getPixelRatio();
				material.uniformsNeedUpdate = true;
			};
			this.group.add(mesh);
			return mesh;
		};
		const { place, index } = pulseShape();
		this.meshes = [
			make(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), [0, 1, 2, 0, 2, 3], GLOW_VERTEX, GLOW_FRAGMENT, false),
			// With its depth, a near pulse hides a far one whichever is drawn first.
			make(place, index, VERTEX, FRAGMENT, true)
		];
		this.meshes.forEach((mesh, i) => (mesh.renderOrder = order + i / 10));
	}

	get count(): number {
		return this.meshes[0].geometry.instanceCount;
	}

	/** `DOT_VALUES` numbers for each, one after another; no more than there is room for. */
	set(places: readonly number[]): void {
		(this.values.array as Float32Array).set(places);
		this.values.clearUpdateRanges();
		this.values.addUpdateRange(0, places.length);
		this.values.needsUpdate = true;
		for (const { geometry } of this.meshes) geometry.instanceCount = places.length / DOT_VALUES;
	}

	dispose(): void {
		for (const { geometry, material } of this.meshes) {
			geometry.dispose();
			material.dispose();
		}
	}
}
