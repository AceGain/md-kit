import { EditorState } from '@codemirror/state';
import { locale } from './index';
import { resources } from './resources';

export function codePhrases() {
  return EditorState.phrases.of(resources[locale()].translation.codemirror);
}
