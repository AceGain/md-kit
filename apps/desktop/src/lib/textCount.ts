// Count Unicode code points, keeping editor positions in UTF-16 offsets.
// Skip allocation of an array of all characters on every keystroke.
export function characterCount(text: string) {
  let length = text.length;
  const pairs = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  while (pairs.test(text)) length--;
  return length;
}
