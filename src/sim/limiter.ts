export interface LimiterState {
  tokens: number;
  level: number;
  window: number;
  used: number;
  previous: number;
}

export const limiterState = (burst: number): LimiterState => ({ tokens: burst, level: 0, window: 0, used: 0, previous: 0 });

/** Returns how many of the arrivals pass during this tick, and the added wait in ms. */
export function admit(
  state: LimiterState, algorithm: string, arrivals: number,
  rate: number, burst: number, time: number, dt: number,
): { passed: number; wait: number } {
  if (algorithm === 'leaky') {
    const passed = Math.min(state.level + arrivals, rate * dt);
    const room = burst + passed;
    state.level = Math.min(state.level + arrivals, room) - passed;
    return { passed, wait: (state.level / rate) * 1000 };
  }
  if (algorithm === 'fixed' || algorithm === 'sliding') {
    const window = Math.floor(time);
    if (window !== state.window) {
      state.previous = window === state.window + 1 ? state.used : 0;
      state.used = 0;
      state.window = window;
    }
    const carried = algorithm === 'sliding' ? state.previous * (1 - (time - window)) : 0;
    const passed = Math.max(0, Math.min(arrivals, rate - state.used - carried));
    state.used += passed;
    return { passed, wait: 0 };
  }
  state.tokens = Math.min(Math.max(burst, rate * dt), state.tokens + rate * dt);
  const passed = Math.min(arrivals, state.tokens);
  state.tokens -= passed;
  return { passed, wait: 0 };
}
