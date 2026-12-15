// Device-wide controls only. Position data stays in its per-work or session store.
export const readerPreferenceKey = 'naikan.readerPreferences.v1';
export const readerDefaults = {
  theme: 0,
  scale: 1,
  serif: false,
  wide: false,
  margin: false,
  vertical: false,
  autoSave: false,
};
export type ReaderPreferences = typeof readerDefaults;

export function decodeReaderPreferences(raw: string | null): ReaderPreferences {
  if (!raw || raw.length > 1024) return readerDefaults;
  try {
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return readerDefaults;
    return {
      theme: [0, 1, 2, 3].includes(p.theme) ? p.theme : readerDefaults.theme,
      scale:
        typeof p.scale === 'number' && p.scale >= 0.8 && p.scale <= 1.8 && Number.isInteger(p.scale * 10)
          ? p.scale
          : readerDefaults.scale,
      serif: p.serif === true,
      wide: p.wide === true,
      margin: p.margin === true,
      vertical: p.vertical === true,
      autoSave: p.autoSave === true,
    };
  } catch {
    return readerDefaults;
  }
}

export function encodeReaderPreferences(prefs: ReaderPreferences): string {
  return JSON.stringify(prefs, Object.keys(readerDefaults));
}
