/**
 * The spin disc's coordinate mapping (pure): the disc's radius stands for SPIN_MAX (0.6 R); a pointer offset from the
 * centre maps linearly onto the tip offset and is clamped onto the rim. The dot is drawn at the same scale, so the
 * disc edge is exactly 0.6 and the safe circle is SPIN_SAFE_MAX / SPIN_MAX of the disc diameter.
 */
export function spinFromPointer(dx: number, dy: number, radius: number, spinMax: number): { a: number; b: number } {
  if (!(radius > 0) || !(spinMax > 0)) return { a: 0, b: 0 }
  let a = (dx / radius) * spinMax
  let b = -(dy / radius) * spinMax
  const l = Math.hypot(a, b)
  if (l > spinMax) {
    a = (a / l) * spinMax
    b = (b / l) * spinMax
  }
  return { a, b }
}

/** Dot position in percent of the disc (left, top): centre 50 %, the rim at 0 % / 100 %. */
export function spinDotPercent(a: number, b: number, spinMax: number): { left: number; top: number } {
  if (!(spinMax > 0)) return { left: 50, top: 50 }
  const l = Math.hypot(a, b)
  const k = l > spinMax ? spinMax / l : 1
  return { left: 50 + ((a * k) / spinMax) * 50, top: 50 - ((b * k) / spinMax) * 50 }
}
