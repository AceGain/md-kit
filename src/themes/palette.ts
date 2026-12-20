import type { Family, Mode } from './preferences';

export interface Appearance { family: Family; mode: Mode }

const rgb = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('');

type Pair = [string, string];

// Keep the palette here, including the colors used by the thumbnail and diagrams.
const accents: Record<'blue' | 'teal', Pair> = {
  blue: [rgb(9, 89, 179), rgb(88, 166, 255)],
  teal: [rgb(0, 100, 96), rgb(69, 202, 186)],
};

interface Palette {
  surface: Pair;
  muted: Pair;
  text: Pair;
  secondary: Pair;
  control: Pair;
  border: Pair;
  accent: Pair;
  selection: Pair;
}

const github: Palette = {
  surface: [rgb(255, 255, 255), rgb(13, 17, 23)],
  muted: [rgb(246, 248, 250), rgb(22, 27, 34)],
  text: [rgb(31, 35, 40), rgb(230, 237, 243)],
  secondary: [rgb(79, 89, 100), rgb(164, 174, 184)],
  control: [rgb(118, 128, 139), rgb(110, 122, 135)],
  border: [rgb(208, 215, 222), rgb(48, 54, 61)],
  accent: accents.blue,
  selection: [rgb(214, 234, 255), rgb(26, 55, 89)],
};

const solarized: Palette = {
  surface: [rgb(253, 246, 227), rgb(0, 43, 54)],
  muted: [rgb(238, 232, 213), rgb(7, 54, 66)],
  text: [rgb(46, 73, 79), rgb(224, 230, 211)],
  secondary: [rgb(69, 93, 98), rgb(168, 189, 185)],
  control: [rgb(102, 128, 130), rgb(114, 152, 156)],
  border: [rgb(210, 207, 185), rgb(37, 80, 89)],
  accent: accents.teal,
  selection: [rgb(200, 227, 211), rgb(14, 79, 85)],
};

export const palettes = { github, solarized };

export const startupSurfaces = {
  neutral: [rgb(255, 255, 255), rgb(38, 38, 38)],
  github: github.surface, solarized: solarized.surface,
};
