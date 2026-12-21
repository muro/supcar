import { describe, expect, it } from 'vitest';
import { InputSchedule, RemoteControls } from './controls.js';

const throttle = { seq: 1, steer: 0, throttle: 1, fire: false, boost: false, horn: false };

describe('Driving inputs', () => {
  it('sends five messages per second while holding the accelerator at any screen rate', () => {
    for (const hz of [30, 60, 120]) {
      const schedule = new InputSchedule();
      const sent = [];
      for (let seq = 0; seq < hz; seq++) {
        const input = { ...throttle, steer: seq % 2 ? 0.001 : 0, seq };
        const route = schedule.next(input, 1000 * seq / hz);
        if (route) sent.push(route);
      }
      expect(sent).toEqual(Array(5).fill('reliable'));
      schedule.reset();
      expect(schedule.next(throttle, 990)).toBe('reliable');
    }
  });

  it('limits noisy steering but sends both button edges immediately', () => {
    const schedule = new InputSchedule();
    expect(schedule.next(throttle, 0)).toBe('reliable');
    const turn = { ...throttle, steer: -0.8 };
    expect(schedule.next(turn, 17)).toBeNull();
    expect(schedule.next(turn, 33)).toBe('steering');
    expect(schedule.next({ ...turn, fire: true }, 37)).toBe('reliable');
    expect(schedule.next(turn, 42)).toBe('reliable');
    expect(schedule.next({ ...turn, boost: true }, 46)).toBe('reliable');
    expect(schedule.next({ ...turn, boost: true, horn: true }, 47)).toBe('reliable');
  });

  it('recovers a dropped last turn from a full reliable refresh', () => {
    const controls = new RemoteControls();
    const schedule = new InputSchedule();
    controls.receive(throttle, schedule.next(throttle, 0)!);
    expect(controls.take()).toEqual(throttle);
    const brake = { ...throttle, seq: 2, steer: -1, throttle: -1 };
    expect(schedule.next(brake, 34)).toBe('steering'); // lost in transit
    expect(controls.take()).toBeUndefined();
    const refresh = { ...brake, seq: 14 };
    const route = schedule.next(refresh, 234);
    expect(route).toBe('reliable');
    controls.receive(refresh, route!);
    expect(controls.take()).toEqual(refresh);
  });

  it('neutralizes all axes and buttons once after missed refreshes, then accepts new controls', () => {
    const controls = new RemoteControls();
    const held = { ...throttle, steer: -1, fire: true, boost: true, horn: true };
    controls.receive(held, 'reliable');
    expect(controls.take()).toEqual(held);
    for (let i = 0; i < 44; i++) expect(controls.take()).toBeUndefined();
    expect(controls.take()).toEqual({ ...throttle, throttle: 0 });
    controls.receive(held, 'steering');
    expect(controls.take()).toBeUndefined();
    controls.receive({ ...held, seq: 2 }, 'reliable');
    expect(controls.take()).toEqual({ ...held, seq: 2 });
  });

  it('keeps the newest axes and plays reliable taps even when channels arrive out of order', () => {
    const controls = new RemoteControls();
    controls.receive(throttle, 'reliable');
    controls.receive({ ...throttle, seq: 5, steer: 1, fire: true }, 'steering');
    controls.receive({ ...throttle, seq: 4, steer: -1 }, 'steering');
    const latest = { ...throttle, seq: 5, steer: 1 };
    expect(controls.take()).toEqual(latest);
    controls.receive({ ...throttle, seq: 2, fire: true }, 'reliable');
    controls.receive({ ...throttle, seq: 3 }, 'reliable');
    expect(controls.take()).toEqual({ ...latest, fire: true });
    expect(controls.take()).toEqual(latest);
    controls.receive({ ...throttle, seq: 4, boost: true }, 'steering');
    expect(controls.take()).toBeUndefined();
  });
});
