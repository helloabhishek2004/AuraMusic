/** Sheet physics, kept free of React Native so it can be tested on its own. */

/** Where a flick would come to rest, using scroll-like deceleration. */
export function projectMomentum(velocity: number, deceleration = 0.99): number {
  'worklet';
  return ((velocity / 1000) * deceleration) / (1 - deceleration);
}

/** Resistance that grows the further something is pulled past its edge. */
export function rubberBand(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * overshoot);
}

/** Close when the flick would carry the sheet past its halfway point. */
export function shouldDismiss(offset: number, velocity: number, height: number): boolean {
  'worklet';
  if (velocity < -100) return false;
  return offset + projectMomentum(velocity) > height / 2;
}

/** Finish at roughly the speed of the finger, without ever feeling slow. */
export function closeDuration(remaining: number, velocity: number): number {
  'worklet';
  if (velocity <= 0) return 240;
  return Math.min(240, Math.max(120, (remaining / velocity) * 2000));
}
