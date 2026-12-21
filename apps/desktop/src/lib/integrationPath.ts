// Produce the same path for the label, clipboard and JSON command line.
// Never rewrite native filesystem paths used for installation or PATH checks.
export function integrationPath(path: string): string {
  if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(path)) return path;
  const windows = path.replace(/\//g, '\\');
  const ordinary = windows
    .replace(/^\\\\\?\\UNC\\(?=[^\\]+\\[^\\]+)/i, '\\\\')
    .replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');

  // Verbatim paths may address files that ordinary Win32 paths cannot.
  if (ordinary !== windows && (ordinary.length >= 260 || ordinary.split('\\').some(part =>
    /[. ]$/.test(part) || /^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))) {
    return windows;
  }
  return ordinary;
}
