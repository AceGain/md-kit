// Measure the main panel before either side of the editor takes space.
// Measuring the remaining canvas instead would repeatedly dock and undock.
export function outlineWidthRem(mainRem: number, split: boolean): number | null {
  const width = Math.min(18.75, Math.max(12.5, mainRem * 0.2));
  const minCanvas = split ? 2 * 27.5 + 0.5 : 37.5;
  return mainRem - width >= minCanvas ? width : null;
}
