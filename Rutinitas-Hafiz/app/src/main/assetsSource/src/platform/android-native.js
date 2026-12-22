// [P2-SINGLE-BRIDGE-ACCESS] Sole JS lookup point for window.RutinitasAndroid (zero deps to avoid cycles).
// Note: src/index.html inline boot-theme script still reads window.RutinitasAndroid before this bundle runs.
export function getAndroidBridge() {
  return (typeof window !== 'undefined' && window.RutinitasAndroid) ? window.RutinitasAndroid : null;
}

export function hasAndroidBridge() {
  return getAndroidBridge() !== null;
}
