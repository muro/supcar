import {
  CanvasTexture, DirectionalLight, EquirectangularReflectionMapping, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  OrthographicCamera, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry,
  Scene, ShadowMaterial, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer,
} from 'three';
import type { CarClassId, CarState, TrackDefinition } from '@supcar/shared';
import { Landscape, type LandscapeFrame } from './landscape.js';
import type { cameraBounds } from '../camera.js';
import { assemble, paintModel, props, vehicles } from './models.js';

const TILE = 192;
const SPAN = 7.5;
const COLS = 3;
const ROWS = 2;

function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, '#000e');
  fade.addColorStop(0.45, '#0009');
  fade.addColorStop(1, '#0000');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  const shadow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  return shadow;
}

/** One WebGL context, shared between the garage and the small in-race vehicle atlas. */
export class ToyStudio {
  private readonly gl: WebGLRenderer;
  private readonly stage = new Scene();
  private readonly cast = new Group();
  private readonly garage = new PerspectiveCamera(26, 1, 0.1, 50);
  private readonly race = new OrthographicCamera(-COLS * SPAN / 2, COLS * SPAN / 2, ROWS * SPAN / 2, -ROWS * SPAN / 2, 0.1, 70);
  private readonly floor = new Group();
  private readonly contact = contactShadow();
  private readonly landscape = new Landscape();
  private readonly models = new Map<CarClassId, Group>();
  private readonly slots = new Map<string, number>();
  private readonly atlas = document.createElement('canvas');
  private readonly atlasCtx: CanvasRenderingContext2D;
  private lastView = '';
  private angle = 0;
  private yaw = 0;
  private dragging = false;
  private dragX = 0;
  private lost = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.atlas.width = COLS * TILE;
    this.atlas.height = ROWS * TILE;
    this.atlasCtx = this.atlas.getContext('2d')!;
    this.gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    // Reflect the same sky and mountains as the turnout in the paint and glass.
    new TextureLoader().load('./assets/rally/pass.webp', texture => {
      texture.colorSpace = SRGBColorSpace;
      texture.mapping = EquirectangularReflectionMapping;
      this.stage.environment = texture;
      this.stage.environmentIntensity = 1.2;
      this.lastView = '';
    });
    const key = new DirectionalLight(0xffdea5, 3.3);
    key.position.set(6, 5, 1);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.016;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 18 });
    this.gl.shadowMap.type = PCFSoftShadowMap;
    const rim = new DirectionalLight(0xffb465, 1.85);
    rim.position.set(-3, 3, 6);
    const ground = new Mesh(new PlaneGeometry(40, 40), new ShadowMaterial({ color: 0x120e10, opacity: 0.65 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.floor.add(ground, this.contact);
    const fill = new DirectionalLight(0xc9e0f7, 0.86);
    fill.position.set(-1, 3, -6);
    this.stage.add(key, rim, fill, new HemisphereLight(0xc7dafa, 0xc0845b, 1.05), this.cast, this.floor);
    this.race.up.set(0, 0, -1);
    this.race.position.set(0, 25, 0);
    this.race.lookAt(0, 0, 0);

    canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.lastView = '';
      this.landscape.reset();
    });
    canvas.addEventListener('pointerdown', e => {
      this.dragging = true;
      this.dragX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      this.yaw += (e.clientX - this.dragX) * 7 / canvas.clientWidth;
      this.dragX = e.clientX;
    });
    canvas.addEventListener('lostpointercapture', () => { this.dragging = false; });
    canvas.addEventListener('dblclick', () => { this.yaw = 0; });
  }

  private place(id: CarClassId, color: string, slot: number) {
    let model = this.cast.children[slot] as Group | undefined;
    if (model?.name === id && model.userData.color === color) return model;
    if (model) {
      for (const child of model.children) {
        if (child instanceof Mesh && child.material.name === 'paint') child.material.dispose();
      }
      this.cast.remove(model);
    }
    let template = this.models.get(id);
    if (!template) this.models.set(id, template = assemble(vehicles[id]()));
    model = template.clone();
    model.name = id;
    model.userData.color = color;
    paintModel(model, color);
    this.cast.add(model);
    if (slot !== this.cast.children.length - 1) {
      this.cast.children.pop();
      this.cast.children.splice(slot, 0, model);
    }
    return model;
  }

  show(id: CarClassId, color: string, dt: number) {
    if (this.lost) return;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const view = [id, color, width, height, dpr].join(':');
    const changed = this.lastView !== view;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (changed) {
      const switched = this.cast.children[0]?.name !== id || this.lastView === 'race';
      if (switched) {
        this.yaw = 0;
        this.angle = reduced || !this.lastView ? 0 : -0.68;
      }
      this.lastView = view;
      this.gl.setSize(Math.round(width * dpr), Math.round(height * dpr), false);
      this.gl.shadowMap.enabled = true;
      this.floor.visible = true;
      this.contact.scale.set(id === 'bike' ? 4.8 : 5.9, id === 'bike' ? 1.55 : 3.6, 1);
      this.garage.aspect = width / height;
      this.garage.updateProjectionMatrix();
      const model = this.place(id, color, 0);
      model.position.set(0, 0, 0);
      for (const part of model.children) if (part.userData.spin) part.rotation.y = 0;
      this.cast.children.forEach((c, i) => { c.visible = i === 0; });
      const span = id === 'heavy' || id === 'chariot' ? 7.7 : id === 'bike' ? 5.8 : id === 'light' ? 6.25 : 6.48;
      const y = id === 'bike' || id === 'heavy' ? 1.15 : id === 'light' ? 0.81 : 0.95;
      const distance = Math.max(span / this.garage.aspect, id === 'heavy' ? 5.8 : id === 'chariot' ? 5.4 : 4.55) / (2 * Math.tan(this.garage.fov * Math.PI / 360));
      this.garage.position.set(0.58, 0.215, -0.79).setLength(distance);
      this.garage.position.y += y;
      this.garage.lookAt(0, y, 0);
    }
    if (!changed && this.yaw === this.angle) return;
    this.angle += (this.yaw - this.angle) * (reduced ? 1 : 1 - Math.exp(-13 * dt));
    if (Math.abs(this.angle - this.yaw) < 0.001) this.angle = this.yaw;
    this.cast.children[0].rotation.set(0, this.angle, 0);
    this.contact.rotation.order = 'YXZ';
    this.contact.rotation.y = this.angle;
    this.gl.render(this.stage, this.garage);
  }

  // Render one pickup per paint color, then reuse it for the entire race.
  private readonly pickups = new Map<string, HTMLCanvasElement>();

  private pickupStamp(color: string) {
    let stamp = this.pickups.get(color);
    if (!stamp) {
      const size = 192;
      const resized = this.canvas.width < size || this.canvas.height < size;
      if (resized) {
        this.lastView = '';
        this.gl.setSize(size, size, false);
      }
      this.gl.shadowMap.enabled = false;
      this.floor.visible = this.cast.visible = false;
      const model = assemble(props.pickup());
      paintModel(model, color);
      this.stage.add(model);
      const camera = new OrthographicCamera(-3, 3, 3, -3, 0.1, 50);
      camera.position.set(0, 9.5, 5);
      camera.lookAt(0, 1.5, 0);
      stamp = document.createElement('canvas');
      stamp.width = stamp.height = size;
      const y = this.canvas.height - size;
      this.gl.setViewport(0, y, size, size);
      this.gl.setScissor(0, y, size, size);
      this.gl.setScissorTest(true);
      try {
        this.gl.render(this.stage, camera);
        stamp.getContext('2d')!.drawImage(this.canvas, 0, 0, size, size, 0, 0, size, size);
      } finally {
        this.gl.setScissorTest(false);
        this.stage.remove(model);
        for (const part of model.children) {
          if (part instanceof Mesh) {
            part.geometry.dispose();
            part.material.dispose();
          }
        }
        this.cast.visible = true;
      }
      this.pickups.set(color, stamp);
    }
    return stamp;
  }

  warmPickup(color: string) {
    if (!this.lost && !this.pickups.has(color)) this.pickupStamp(color);
  }

  drawPickup(ctx: CanvasRenderingContext2D, color: string) {
    if (this.lost) return false;
    // The recessed icon panel sits 1.135 units above the base of the model.
    ctx.drawImage(this.pickupStamp(color), -36, -38.3, 72, 72);
    return true;
  }

  get available() { return !this.lost; }

  drawLandscape(ctx: CanvasRenderingContext2D, track: TrackDefinition, bounds: ReturnType<typeof cameraBounds>,
                frame: LandscapeFrame) {
    const { width, height } = ctx.canvas;
    if (this.lost) return;
    // Reserve enough room for both passes. Keep the buffer dimensions constant
    // between scenery and cars so the driver doesn't reallocate on every frame.
    const scale = Math.min(1, 1440 / Math.max(width, height));
    const w = Math.max(COLS * TILE, Math.round(width * scale));
    const h = Math.max(ROWS * TILE, Math.round(height * scale));
    if (this.lastView !== 'race' || this.canvas.width !== w || this.canvas.height !== h) {
      this.gl.setSize(w, h, false);
      this.gl.shadowMap.enabled = false;
      this.floor.visible = false;
      this.lastView = 'race';
    }
    this.gl.setScissorTest(false);
    this.gl.setViewport(0, 0, w, h);
    this.landscape.draw(this.gl, track, bounds, frame);
    ctx.drawImage(this.canvas, bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
  }

  hasModel(id: string) {
    return this.slots.has(id);
  }

  // Place the cars in camera space so each occupies an isolated tile in the same draw.
  prepareRace(cars: CarState[], isVisible: (car: CarState) => boolean) {
    this.slots.clear();
    if (this.lost) return;
    if (this.lastView !== 'race' || this.canvas.width < COLS * TILE || this.canvas.height < ROWS * TILE) {
      this.gl.setSize(COLS * TILE, ROWS * TILE, false);
      this.gl.shadowMap.enabled = false;
      this.floor.visible = false;
      this.lastView = 'race';
    }
    this.cast.children.forEach(c => { c.visible = false; });
    // Keep each driver's slot through wrecks to avoid rebuilding the other five instances.
    for (const [slot, car] of cars.entries()) {
      if (slot >= COLS * ROWS) break;
      const model = this.place(car.carClass, car.color, slot);
      if (!isVisible(car)) {
        model.visible = false;
        continue;
      }
      this.slots.set(car.id, slot);
      model.visible = true;
      const x = slot % COLS - (COLS - 1) / 2;
      const y = (ROWS - 1) / 2 - Math.floor(slot / COLS);
      model.position.set(x * SPAN, y * SPAN, 0).applyQuaternion(this.race.quaternion);
      model.position.y -= 0.85;
      if (!car.alive) {
        model.rotation.set(0, -car.angle, 0);
        continue;
      }
      const lean = Math.max(-1, Math.min(1, car.angularVel / 3)) * (car.carClass === 'bike' ? 0.4 : -0.075);
      const pitch = car.z > 0 ? Math.max(-0.4, Math.min(0.4, car.vz / 580)) : car.boosting ? 0.045 : 0;
      if (car.carClass === 'chariot') {
        for (const part of model.children) {
          if (part.userData.spin) part.rotation.y = -part.userData.spin * car.scytheSpin;
        }
      }
      // Gravity takes vz from +launchVz to -launchVz. Roll once around the
      // chassis center, synchronized across clients regardless of frame rate.
      const roll = car.launchVz > 0 ? Math.PI * (1 - car.vz / car.launchVz) : 0;
      model.rotation.set(lean + roll, -car.angle, pitch, 'YZX');
      if (roll) {
        model.position.y += 0.85;
        model.position.sub(new Vector3(0, 0.85, 0).applyQuaternion(model.quaternion));
      }
    }
    if (this.slots.size === 0) return;
    const y = this.canvas.height - ROWS * TILE;
    this.gl.setViewport(0, y, COLS * TILE, ROWS * TILE);
    this.gl.setScissor(0, y, COLS * TILE, ROWS * TILE);
    this.gl.setScissorTest(true);
    try {
      this.gl.render(this.stage, this.race);
      // Copy into an isolated 2D atlas so later landscape draws on the WebGL canvas cannot alias car tiles.
      this.atlasCtx.clearRect(0, 0, this.atlas.width, this.atlas.height);
      this.atlasCtx.drawImage(this.canvas, 0, 0, this.atlas.width, this.atlas.height, 0, 0, this.atlas.width, this.atlas.height);
    } finally {
      this.gl.setScissorTest(false);
    }
  }

  drawCar(ctx: CanvasRenderingContext2D, car: CarState) {
    const slot = this.slots.get(car.id);
    if (slot === undefined) return false;
    const size = SPAN * 11;
    ctx.save();
    ctx.rotate(-car.angle);
    ctx.drawImage(this.atlas, slot % COLS * TILE, Math.floor(slot / COLS) * TILE, TILE, TILE,
      -size / 2, -size / 2, size, size);
    ctx.restore();
    return true;
  }
}
