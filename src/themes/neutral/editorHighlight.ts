import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

// The same syntax roles work on the document canvas and the muted code surface.
// CSS resolves light/dark mode even for editors detached during a theme switch.
export const editorHighlight = syntaxHighlighting(HighlightStyle.define([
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
  { tag: tags.link, textDecoration: 'underline' },
  { tag: tags.heading, textDecoration: 'underline', fontWeight: 'bold' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
]));
