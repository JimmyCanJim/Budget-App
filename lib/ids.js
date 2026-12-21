// Record ids: short, unique enough for one person's data on one device.
export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
