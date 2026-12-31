import {
  CanvasTexture, DoubleSide, InstancedMesh, Matrix4, PerspectiveCamera, Scene, ShaderMaterial, Texture, Vector3, WebGLRenderer,
} from 'three';
import type { TrackDefinition } from '@supcar/shared';
import type { cameraBounds } from '../camera.js';
import { sceneryFor, type SceneryObject, type SceneryWeather } from '../scenery.js';
import { gardenModel } from './garden.js';

type View = ReturnType<typeof cameraBounds>;
type Kind = SceneryObject['kind'];

export interface LandscapeFrame {
  branches: HTMLImageElement;
  villa: HTMLCanvasElement;
  conditions: SceneryWeather;
  seconds: number;
}

// World coordinates are shared with the road. Gusts travel across the course,
// not across the display. Height keeps the roots still, even in a storm.
const vertexShader = `
  attribute vec4 pigment;
  uniform float seconds, overcast, bend, wind;
  varying float exposure;
  uniform bool shadow;
  varying vec4 paint;
  varying vec2 tex;
  void main() {
    vec3 root = instanceMatrix[3].xyz;
    vec3 p = (instanceMatrix * vec4(position, 1.)).xyz;
    vec3 n = normalize(mat3(instanceMatrix) * normal);
    if (bend > 0. && wind > 0.) {
      float phase = dot(root.xz, vec2(0.021, -0.008));
      float gust = sin(seconds * 2.35 - phase) + 0.47 * sin(seconds * 4.1 - phase * 1.7);
      float ripple = sin(seconds * 6.2 - dot(p.xz, vec2(0.13, 0.07)));
      float strength = bend * p.y * wind;
      p.xz += strength * vec2(0.78 + 0.79 * gust + 0.21 * ripple, 0.34 * gust - 0.27 + 0.16 * ripple);
    }
    if (shadow) {
      p.xz += vec2(0.53, 0.48) * p.y;
      p.y = 0.;
    } else {
      // A modest oblique projection reveals the near wall. The ground plane
      // stays exactly aligned with the top-down camera at every zoom.
      p.z -= 0.54 * p.y;
    }
    float sun = dot(n * (n.y < 0. ? -1. : 1.), normalize(vec3(-0.65,0.88,-0.5)));
    float light = mix(0.91 + 0.19 * sun, 0.92, overcast);
    paint = vec4(pigment.rgb * light, pigment.a);
    if (bend > 0.) {
      // Mix sunlit ochre, deep green and silvery blue through the stands.
      float tone = cos(root.x * 2.45 + root.z * 0.86);
      float tip = smoothstep(0., 110., p.y);
      paint.rgb *= mix(vec3(0.78, 0.93, 1.14), vec3(1.22, 1.02, 0.78), tone * 0.5 + 0.5);
      paint.rgb *= mix(vec3(0.84, 0.87, 0.96), vec3(1.12, 1.08, 1.), tip);
    }
    exposure = abs(n.y);
    tex = vec2(uv.x / 540., 1. - uv.y / 540.);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }
`;

const fragmentShader = `
  uniform sampler2D villa, branches;
  uniform float bend;
  uniform bool shadow;
  uniform float rain, snow, overcast, night, windows;
  varying float exposure;
  varying vec2 tex;
  varying vec4 paint;
  void main() {
    vec4 sampleColor = vec4(1.);
    if (tex.x >= 0.) {
      sampleColor = bend > 0. ? texture2D(branches, tex) : texture2D(villa, tex);
      if (sampleColor.a < 0.36) discard;
    }
    if (shadow) {
      // Opaque writes of the same premultiplied value give one clean shadow
      // even where hundreds of branches overlap on the ground.
      float opacity = mix(0.55, 0.18, max(overcast, night * 0.8));
      gl_FragColor = vec4(vec3(0.085, 0.075, 0.21) * opacity, opacity);
    } else {
      vec3 color = paint.rgb * sampleColor.rgb;
      // Snow settles on roofs and upward-facing branches while walls and
      // windows retain their color. The same camera also sees the night lights.
      float snowcap = bend > 0. ? smoothstep(0.11, 0.56, color.g) * 0.76 + 0.06
                                : smoothstep(0.18, 0.94, exposure) * (0.63 + 0.31 * color.g);
      color = mix(color, vec3(0.86, 0.93, 1.), snow * snowcap);
      color = mix(color, vec3(0.11, 0.21, 0.35), rain * 0.29);
      color = mix(color, vec3(0.03, 0.075, 0.19), night * 0.61);
      color = mix(color, vec3(1., 0.74, 0.28), paint.a * windows);
      gl_FragColor = vec4(color, 1.);
    }
  }
`;

const flexibility: Record<Kind, number> = {
  villa: 0, lodge: 0, mill: 0, logs: 0, rocks: 0, coils: 0,
  olive: 0.075, pine: 0.083, fir: 0.075, cypress: 0.085, grass: 0.52, fern: 0.45, flowers: 0.34,
};

export class Landscape {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 1, 1, 12000);
  private readonly transform = new Matrix4();
  private readonly scale = new Vector3();
  private readonly layers = new Map<Kind, { mesh: InstancedMesh; material: ShaderMaterial; plants: SceneryObject[]; margin: number }>();
  private branchesTex: Texture | null = null;
  private villaTex: CanvasTexture | null = null;
  private current?: TrackDefinition;
  private visibleArea?: View;

  reset() {
    this.visibleArea = undefined;
    if (this.branchesTex) this.branchesTex.needsUpdate = true;
    if (this.villaTex) this.villaTex.needsUpdate = true;
  }

  private populate(track: TrackDefinition) {
    this.current = track;
    this.visibleArea = undefined;
    for (const layer of this.layers.values()) {
      layer.mesh.dispose();
      layer.mesh.geometry.dispose();
      layer.material.dispose();
    }
    this.layers.clear();
    this.scene.clear();
    const layout = sceneryFor(track);
    for (const kind of Object.keys(flexibility) as Kind[]) {
      const plants = layout.filter(o => o.kind === kind);
      if (!plants.length) continue;
      // Each layer owns its own ShaderMaterial and bend uniform so rigid buildings and foliage never swap textures.
      const material = new ShaderMaterial({
        side: DoubleSide, vertexShader, fragmentShader,
        uniforms: {
          snow: { value: 0 }, rain: { value: 0 }, seconds: { value: 0 },
          night: { value: 0 }, windows: { value: 0 }, overcast: { value: 0 }, wind: { value: 0 },
          branches: { value: this.branchesTex },
          shadow: { value: false }, villa: { value: this.villaTex },
          bend: { value: flexibility[kind] },
        },
      });
      const mesh = new InstancedMesh(gardenModel(kind), material, plants.length);
      mesh.frustumCulled = false;
      // Include the projection of high points and their shadows in the bounds.
      // The villa's origin is the corner of its terrace, not its center.
      mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox!;
      const reach = Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z));
      this.layers.set(kind, { mesh, material, plants, margin: reach + max.y * (1 + 2 * flexibility[kind]) });
      this.scene.add(mesh);
    }
  }

  // Keep a small extra strip around the camera. Most frames only change
  // the wind and camera uniforms, without uploading the instance matrices.
  private updateVisible(view: View) {
    const area = this.visibleArea;
    if (area && view.left >= area.left && view.right <= area.right &&
        view.top >= area.top && view.bottom <= area.bottom &&
        area.right - area.left < view.right - view.left + 200 &&
        area.bottom - area.top < view.bottom - view.top + 200) return;
    const { left, right, top, bottom } = this.visibleArea = {
      left: view.left - 42, right: view.right + 42,
      top: view.top - 42, bottom: view.bottom + 42,
    };
    for (const { mesh, plants, margin } of this.layers.values()) {
      let visible = 0;
      for (const { x, y, size, angle } of plants) {
        const pad = size * margin;
        if (x < left - pad || x > right + pad || y < top - pad || y > bottom + pad) continue;
        this.transform.makeRotationY(angle).scale(this.scale.setScalar(size));
        mesh.setMatrixAt(visible++, this.transform.setPosition(x, 0, y));
      }
      mesh.count = visible;
      mesh.visible = visible > 0;
      if (visible) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, visible * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  draw(gl: WebGLRenderer, track: TrackDefinition, view: View, frame: LandscapeFrame) {
    const { branches, villa, seconds, conditions } = frame;
    const { rain, wind, snow, snowfall, night, dusk } = conditions;
    if (this.current !== track) this.populate(track);
    if (!this.branchesTex) {
      this.branchesTex = new Texture(branches);
      this.branchesTex.needsUpdate = true;
    }
    if (!this.villaTex) this.villaTex = new CanvasTexture(villa);
    const overcast = Math.max(rain, snowfall);
    const nightVal = night ? 1 : 0;
    const windowsVal = night ? 1 : dusk ? 0.84 : overcast * 0.66;
    const snowVal = snow ? 1 : 0;
    for (const { material } of this.layers.values()) {
      const u = material.uniforms;
      u.branches.value = this.branchesTex;
      u.villa.value = this.villaTex;
      u.wind.value = wind;
      u.overcast.value = overcast;
      u.night.value = nightVal;
      u.windows.value = windowsVal;
      u.seconds.value = seconds;
      u.rain.value = rain;
      u.snow.value = snowVal;
    }
    const { left, right, top, bottom } = view;
    const distance = Math.max(2650, (right - left) * 2, (bottom - top) * 2);
    this.camera.aspect = (right - left) / (bottom - top);
    this.camera.fov = 360 / Math.PI * Math.atan((bottom - top) / (2 * distance));
    this.camera.far = distance + 500;
    this.camera.position.set((left + right) / 2, distance, (top + bottom) / 2);
    this.camera.rotation.x = -Math.PI / 2;
    this.camera.updateProjectionMatrix();
    this.updateVisible(view);

    // Draw the same bent geometry projected onto the ground first, then the
    // visible models. Keep one depth buffer and one WebGL context for the race.
    for (const { material } of this.layers.values()) material.uniforms.shadow.value = true;
    gl.render(this.scene, this.camera);
    gl.autoClear = false;
    try {
      for (const { material } of this.layers.values()) material.uniforms.shadow.value = false;
      gl.render(this.scene, this.camera);
    } finally {
      gl.autoClear = true;
    }
  }
}
