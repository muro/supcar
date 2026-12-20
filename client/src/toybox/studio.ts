import {
  CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  OrthographicCamera, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Scene, ShadowMaterial, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CarClassId, CarState, SceneryPropDef } from '@supcar/shared';
import { assemble, paintModel, props, vehicles } from './models.js';

const TILE = 128;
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
  private readonly models = new Map<CarClassId, Group>();
  private readonly slots = new Map<string, number>();
  private lastView = '';
  private angle = 0;
  private yaw = 0;
  private dragging = false;
  private dragX = 0;
  private lost = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    const room = new RoomEnvironment();
    const pmrem = new PMREMGenerator(this.gl);
    this.stage.environment = pmrem.fromScene(room, 0.04).texture;
    this.stage.environmentIntensity = 0.62;
    room.dispose();
    pmrem.dispose();

    const key = new DirectionalLight(0xfff2dd, 2.45);
    key.position.set(5, 8, -3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.016;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 18 });
    this.gl.shadowMap.type = PCFSoftShadowMap;
    const rim = new DirectionalLight(0xb5dfff, 2.85);
    rim.position.set(-3, 4, 6);
    const ground = new Mesh(new PlaneGeometry(40, 40), new ShadowMaterial({ color: 0x472006, opacity: 0.28 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.floor.add(ground, this.contact);
    this.stage.add(key, rim, new HemisphereLight(0xfffcff, 0xffbb91, 0.64), this.cast, this.floor);
    this.race.position.set(0, 25, 14);
    this.race.lookAt(0, 0, 0);

    canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.lastView = '';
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
      const span = id === 'heavy' || id === 'chariot' ? 7.7 : id === 'bike' ? 5.8 : 6.48;
      const y = id === 'bike' || id === 'heavy' ? 1.15 : 0.95;
      const distance = Math.max(span / this.garage.aspect, id === 'heavy' ? 5.8 : id === 'chariot' ? 5.4 : 4.55) / (2 * Math.tan(this.garage.fov * Math.PI / 360));
      this.garage.position.set(0.63, 0.385, -0.735).setLength(distance);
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

  // Static miniatures are lit once per kind, then stamped into the cached track.
  private readonly scenery = new Map<string, HTMLCanvasElement>();

  private stamp(kind: keyof typeof props, color = '') {
    const key = kind + color;
    const wide = kind === 'building' || kind === 'grandstand';
    const span = wide ? 14 : 6;
    const height = wide ? 7 : 6;
    let stamp = this.scenery.get(key);
    if (!stamp) {
      this.lastView = '';
      this.gl.shadowMap.enabled = false;
      this.floor.visible = this.cast.visible = false;
      const model = assemble(props[kind]());
      if (color) paintModel(model, color);
      this.stage.add(model);
      const camera = new OrthographicCamera(-span / 2, span / 2, height / 2, -height / 2, 0.1, 50);
      camera.position.set(0, 9.5, 5);
      camera.lookAt(0, 1.5, 0);
      stamp = document.createElement('canvas');
      stamp.width = span * 32;
      stamp.height = height * 32;
      this.gl.setSize(stamp.width, stamp.height, false);
      this.gl.render(this.stage, camera);
      stamp.getContext('2d')!.drawImage(this.canvas, 0, 0);
      this.scenery.set(key, stamp);
      this.stage.remove(model);
      for (const part of model.children) {
        if (part instanceof Mesh) {
          part.geometry.dispose();
          part.material.dispose();
        }
      }
      this.cast.visible = true;
    }
    return stamp;
  }

  drawPickup(ctx: CanvasRenderingContext2D, color: string) {
    if (this.lost) return false;
    // The recessed icon panel sits 1.135 units above the base of the model.
    ctx.drawImage(this.stamp('pickup', color), -36, -38.3, 72, 72);
    return true;
  }

  drawScenery(ctx: CanvasRenderingContext2D, prop: SceneryPropDef) {
    if (this.lost || prop.kind === 'water_pond') return false;
    const wide = prop.kind === 'building' || prop.kind === 'grandstand';
    const unit = wide ? prop.w / 12 : prop.w * 0.54;
    const stamp = this.stamp(prop.kind);
    const span = stamp.width / 32, height = stamp.height / 32;
    ctx.save();
    ctx.translate(prop.x, prop.y);
    if (wide) ctx.rotate(prop.angle);
    ctx.scale(unit, unit);
    ctx.fillStyle = 'rgba(73, 33, 9, 0.32)';
    ctx.beginPath();
    if (wide) ctx.roundRect(-5.8, -0.85, 12, 2.85, 0.2);
    else ctx.ellipse(0.48, 0.55, 1.52, 1.12, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(stamp, -span / 2, -height / 2 - 0.8, span, height);
    ctx.restore();
    return true;
  }

  hasModel(id: string) {
    return this.slots.has(id);
  }

  // Place the cars in camera space so each occupies an isolated tile in the same draw.
  prepareRace(cars: CarState[], isVisible: (car: CarState) => boolean) {
    this.slots.clear();
    if (this.lost) return;
    if (this.lastView !== 'race') {
      this.gl.setSize(COLS * TILE, ROWS * TILE, false);
      this.gl.shadowMap.enabled = false;
      this.floor.visible = false;
      this.lastView = 'race';
    }
    this.cast.children.forEach(c => { c.visible = false; });
    // Keep each driver's slot through wrecks to avoid rebuilding the other five instances.
    for (const [slot, car] of cars.entries()) {
      const model = this.place(car.carClass, car.color, slot);
      if (!car.alive || !isVisible(car)) {
        model.visible = false;
        continue;
      }
      this.slots.set(car.id, slot);
      model.visible = true;
      const x = slot % COLS - (COLS - 1) / 2;
      const y = (ROWS - 1) / 2 - Math.floor(slot / COLS);
      model.position.set(x * SPAN, y * SPAN, 0).applyQuaternion(this.race.quaternion);
      model.position.y -= 0.85;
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
    this.gl.render(this.stage, this.race);
  }

  drawCar(ctx: CanvasRenderingContext2D, car: CarState) {
    const slot = this.slots.get(car.id);
    if (slot === undefined) return false;
    const size = SPAN * 11;
    ctx.save();
    ctx.rotate(-car.angle);
    ctx.drawImage(this.canvas, slot % COLS * TILE, Math.floor(slot / COLS) * TILE, TILE, TILE,
      -size / 2, -size / 2 - 4, size, size);
    ctx.restore();
    return true;
  }
}
