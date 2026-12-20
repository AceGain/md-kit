import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Tag, tags } from '@lezer/highlight';

// The same syntax roles work on the document canvas and the muted code surface.
// CSS resolves light/dark mode even for editors detached during a theme switch.
const codeStyles = [
  { tag: tags.keyword, color: 'var(--color-syntax-keyword)' },
  { tag: [tags.comment, tags.meta], color: 'var(--color-syntax-comment)' },
  { tag: [tags.string, tags.character, tags.regexp, tags.inserted], color: 'var(--color-syntax-string)' },
  { tag: tags.number, color: 'var(--color-syntax-number)' },
  { tag: [tags.atom, tags.bool, tags.constant(tags.name), tags.escape], color: 'var(--color-syntax-constant)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--color-syntax-type)' },
  { tag: tags.variableName, color: 'var(--color-syntax-variable)' },
  { tag: tags.propertyName, color: 'var(--color-syntax-property)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.url, tags.labelName],
    color: 'var(--color-syntax-function)' },
  { tag: tags.operator, color: 'var(--color-syntax-operator)' },
  { tag: tags.punctuation, color: 'var(--color-syntax-punctuation)' },
  { tag: [tags.tagName, tags.invalid, tags.deleted], color: 'var(--color-syntax-tag)' },
  { tag: tags.attributeName, color: 'var(--color-syntax-attribute)' },
];

const emphasis = [
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
];

export const editorHighlight = syntaxHighlighting(HighlightStyle.define([
  ...codeStyles,
  { tag: tags.link, textDecoration: 'underline' },
  { tag: tags.heading, textDecoration: 'underline', fontWeight: 'bold' },
  ...emphasis,
]));

// Distinct Markdown markers inherit the ordinary separator style in dark mode.
export const listMarker = Tag.define(tags.separator);
export const quoteMarker = Tag.define(tags.separator);

// Map Markdown to semantic syntax roles shared by all light palettes.
// https://github.com/primer/github-vscode-theme/blob/main/src/theme-syntax.js
const lightSourceHighlight = HighlightStyle.define([
  { tag: tags.quote, color: 'var(--color-syntax-tag)' },
  { tag: tags.link, color: 'var(--color-syntax-constant)' },
  ...codeStyles,
  { tag: [tags.contentSeparator, tags.separator], color: 'var(--color-syntax-punctuation)' },
  { tag: quoteMarker, color: 'var(--color-syntax-tag)' },
  { tag: listMarker, color: 'var(--color-syntax-type)' },
  { tag: tags.heading, color: 'var(--color-syntax-constant)', fontWeight: 'bold' },
  { tag: tags.monospace, color: 'var(--color-syntax-constant)' },
  ...emphasis,
], { themeType: 'light' });

const darkSourceHighlight = HighlightStyle.define([
  { tag: tags.quote, color: 'var(--color-syntax-comment)' },
  { tag: tags.link, color: 'var(--color-syntax-function)' },
  ...codeStyles,
  { tag: [tags.contentSeparator, tags.separator], color: 'var(--color-syntax-function)' },
  { tag: tags.heading, color: 'var(--mdkit-source-heading, var(--color-text-error))', fontWeight: 'bold' },
  { tag: tags.monospace, color: 'var(--color-syntax-property)' },
  ...emphasis,
], { themeType: 'dark' });

export const sourceHighlight = [
  syntaxHighlighting(lightSourceHighlight),
  syntaxHighlighting(darkSourceHighlight),
];
