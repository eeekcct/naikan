import {decodeHome, type HomeSection} from './home-preferences';
import {encodePins, readPins, type Tab} from './tabs';
import type {Brain} from './model';

// Owned by the repository session, not the shorter-lived snapshot transport.
// Keep only explicitly saved choices, never objects, queries or screen state.
export function sessionLayout(signal: AbortSignal) {
  let pins: string | null = null, home: string | null = null;
  signal.addEventListener('abort', () => { pins = home = null; }, {once:true});
  return {
    saveTabs(b: Brain, next: Tab[] | null) {
      if (!signal.aborted) pins = next ? encodePins(b,next) : null;
    },
    tabs(b: Brain) { return readPins(b,pins); },
    saveHome(next: HomeSection[]) {
      if (!signal.aborted) home = JSON.stringify(next);
    },
    home() { return decodeHome(home); },
  };
}
