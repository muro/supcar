import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputController } from './input.js';

function browser() {
  const coarse = Object.assign(new EventTarget(), { matches: false });
  const device = { maxTouchPoints: 0, getGamepads: vi.fn(() => [] as Gamepad[]) };
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('navigator', device);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => coarse }));
  vi.stubGlobal('document', page);
  return { coarse, device, page };
}

function pointer(type: string, pointerId: number, pointerType = 'touch') {
  return Object.assign(new Event(type), { pointerId, pointerType, clientX: 66, clientY: 118 });
}

function controls(input: InputController) {
  const button = () => {
    const classes = new Set<string>();
    return Object.assign(new EventTarget(), {
      classList: { add: classes.add.bind(classes), remove: classes.delete.bind(classes), contains: classes.has.bind(classes) },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 132, height: 132 }),
    }) as unknown as HTMLElement;
  };
  const elements = {
    stickBase: button(), steerLeftBtn: button(), steerRightBtn: button(), brakeBtn: button(),
    directBrakeBtn: button(), tiltBrakeZone: button(), fireBtn: button(), boostBtn: button(),
  };
  input.bindTouchControls(elements);
  return elements;
}

afterEach(() => vi.unstubAllGlobals());

describe('phone race controls', () => {
  it('shows controls on the first real touch even when the browser reports only a mouse', () => {
    browser();
    const onStatusChange = vi.fn();
    const input = new InputController({ onStatusChange });
    window.dispatchEvent(pointer('pointerdown', 1, 'mouse'));
    expect(input.isTouchDevice).toBe(false);
    expect(input.poll(true).throttle).toBe(0);
    window.dispatchEvent(pointer('pointerdown', 2));
    expect(input.isTouchDevice).toBe(true);
    expect(input.poll(true).throttle).toBe(1);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('pageshow'));
    expect(input.isTouchDevice).toBe(true);
    expect(onStatusChange).toHaveBeenCalledOnce();
  });

  it('detects touch after returning to the game and retains it when a mouse takes over', () => {
    const { device, page } = browser();
    const input = new InputController();
    device.maxTouchPoints = 5;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(input.isTouchDevice).toBe(true);
    device.maxTouchPoints = 0;
    window.dispatchEvent(new Event('focus'));
    expect(input.isTouchDevice).toBe(true);
  });

  it('tracks a late secondary touchscreen and keeps polling when gamepad access is denied', () => {
    const { coarse, device } = browser();
    const input = new InputController();
    coarse.matches = true;
    coarse.dispatchEvent(new Event('change'));
    expect(input.isTouchDevice).toBe(true);
    device.getGamepads.mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    const { stickBase, fireBtn } = controls(input);
    stickBase.dispatchEvent(pointer('pointerdown', 1));
    fireBtn.dispatchEvent(pointer('pointerdown', 2));
    expect(input.poll(true)).toMatchObject({ steer: 1, fire: true });
    window.dispatchEvent(pointer('pointercancel', 1));
    expect(input.poll(true)).toMatchObject({ steer: 0, fire: true });
    window.dispatchEvent(pointer('pointerup', 2));
    expect(input.poll(true).fire).toBe(false);
    expect(device.getGamepads).toHaveBeenCalledOnce();
  });

  it('releases held inputs when hidden and accepts a new finger after returning', () => {
    const { page } = browser();
    const input = new InputController();
    const { stickBase, directBrakeBtn } = controls(input);
    stickBase.dispatchEvent(pointer('pointerdown', 11));
    directBrakeBtn.dispatchEvent(pointer('pointerdown', 12));
    expect(input.poll(true)).toMatchObject({ steer: 1, throttle: -1 });
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(input.touchVisual.active).toBe(false);
    expect(directBrakeBtn.classList.contains('is-pressed')).toBe(false);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    stickBase.dispatchEvent(pointer('pointerdown', 13));
    expect(input.poll(true)).toMatchObject({ steer: 1, throttle: 1 });
    window.dispatchEvent(pointer('lostpointercapture', 13));
    expect(input.touchVisual.active).toBe(false);
  });

  it('keeps a button held until the last finger lifts and clears it on mode changes', async () => {
    browser();
    const input = new InputController();
    const { fireBtn } = controls(input);
    fireBtn.dispatchEvent(pointer('pointerdown', 1));
    fireBtn.dispatchEvent(pointer('pointerdown', 2));
    window.dispatchEvent(pointer('pointerup', 1));
    expect(input.poll(true).fire).toBe(true);
    await input.setSteerMode('buttons');
    expect(input.poll(true).fire).toBe(false);
    expect(fireBtn.classList.contains('is-pressed')).toBe(false);
  });
});
