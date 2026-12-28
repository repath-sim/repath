/**
 * The current's dots: each a disc that faces the camera, held just clear of
 * the wire it runs on, so all of it is seen from any side. It is never under a
 * least size on the screen, has a dark rim for the pale wires, and takes no
 * light and no tone mapping. All of them are one mesh, of two triangles each.
 */

import { Color, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector4, type WebGLRenderer } from 'three';

/** The least radius of a dot's bright middle, and the width of its rim, in pixels of the page. */
const LEAST_RADIUS = 2.5;
const RIM = 1.2;

/** Deeper than the flat board's pale yellow, which is lost on a white board seen small. */
const COLOUR = '#ffd21f';

/** How much thicker than its wire a dot is, seen close. */
const PROUD = 1.15;

/** The numbers `set` takes for each dot: where it is, the radius of its wire, and how much of it there is. */
export const DOT_VALUES = 5;

export const DOT_TRIANGLES = 2;

const VERTEX = /* glsl */ `
uniform float viewHeight;
varying vec2 vAt;
varying float vCore;

void main() {
	vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
	float wire = length(instanceMatrix[0].xyz);
	float fade = length(instanceMatrix[1].xyz);
	// The magnifier looks straight down with no perspective.
	bool flatView = projectionMatrix[2][3] == 0.0;
	// Toward the camera along the line of sight, so it stays over the same point of the wire.
	centre.xyz += (flatView ? vec3(0.0, 0.0, 1.0) : normalize(-centre.xyz)) * (wire * 2.0);
	// What one pixel of the page is, this far from the camera.
	float pixel = 2.0 * (flatView ? 1.0 : -centre.z) / (projectionMatrix[1][1] * viewHeight);
	float core = max(wire * ${PROUD.toFixed(2)}, ${LEAST_RADIUS.toFixed(2)} * pixel);
	float radius = (core + max(${RIM.toFixed(2)} * pixel, core * 0.22)) * fade;
	centre.xy += position.xy * radius;
	vAt = position.xy;
	vCore = core * fade / radius;
	gl_Position = projectionMatrix * centre;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 colour;
uniform vec3 rim;
varying vec2 vAt;
varying float vCore;

void main() {
	float out_ = length(vAt);
	float soft = fwidth(out_);
	float cover = 1.0 - smoothstep(1.0 - soft, 1.0, out_);
	if (cover <= 0.0) discard;
	gl_FragColor = vec4(mix(colour, rim, smoothstep(vCore - soft, vCore + soft, out_)), cover);
	#include <colorspace_fragment>
}
`;

export class Dots {
	mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;

	constructor(room: number) {
		const material = new ShaderMaterial({
			vertexShader: VERTEX,
			fragmentShader: FRAGMENT,
			uniforms: { viewHeight: { value: 1 }, colour: { value: new Color(COLOUR) }, rim: { value: new Color('#171204') } }
		});
		// The edge is smoothed by the samples of the canvas, with nothing to sort.
		material.alphaToCoverage = true;
		this.mesh = new InstancedMesh(new PlaneGeometry(2, 2), material, room);
		this.mesh.frustumCulled = false;
		const view = new Vector4();
		// The view is the canvas, or the magnifier's corner of it.
		this.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
			material.uniforms.viewHeight.value = renderer.getCurrentViewport(view).w / renderer.getPixelRatio();
			material.uniformsNeedUpdate = true;
		};
	}

	get room(): number {
		return this.mesh.instanceMatrix.count;
	}

	get count(): number {
		return this.mesh.count;
	}

	/** `DOT_VALUES` numbers for each dot, one dot after another; no more dots than there is room for. */
	set(places: readonly number[]): void {
		const count = places.length / DOT_VALUES;
		const at = new Matrix4();
		for (let i = 0; i < count; i++) {
			const [x, y, z, wire, fade] = places.slice(DOT_VALUES * i, DOT_VALUES * (i + 1));
			// The wire and the fade go to the shader as the lengths of the matrix's first two columns.
			this.mesh.setMatrixAt(i, at.makeScale(wire, fade, 1).setPosition(x, y, z));
		}
		this.mesh.count = count;
		this.mesh.instanceMatrix.needsUpdate = true;
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}
