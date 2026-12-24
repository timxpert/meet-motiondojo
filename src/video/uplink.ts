type Layer = { rid?: string; active?: boolean };

/** A phone sends its camera and its screen over one connection. With both at full size, the screen reached the class
 *  1 to 2 seconds late on a 3 Mbps link; without the largest camera picture, 0.4. The face is a small tile then anyway.
 *  Gives back the camera's sizes with the largest on or off, or null when nothing has to change. */
export function cameraSizes<T extends Layer>(sizes: T[], sharing: boolean): T[] | null {
  const [largest, ...rest] = sizes;
  if (!rest.length || (largest.active ?? true) === !sharing) return null;
  return [{ ...largest, active: !sharing }, ...rest];
}
