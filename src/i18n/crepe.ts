import { shallowRef } from '@vue/reactivity';
import i18n from 'i18next';
import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import type { PlaceholderFeatureConfig } from '@milkdown/crepe/feature/placeholder';
import { codeBlockConfig } from '@milkdown/kit/component/code-block';
import { imageBlockConfig } from '@milkdown/kit/component/image-block';
import { inlineImageConfig } from '@milkdown/kit/component/image-inline';
import { linkTooltipConfig } from '@milkdown/kit/component/link-tooltip';
import { t } from './index';

// Crepe computes the slash menu and toolbar in Vue. Invalidate those computed
// labels without replacing any ProseMirror session, selection or undo history.
const translate = shallowRef(i18n.getFixedT(i18n.language));
i18n.on('languageChanged', language => { translate.value = i18n.getFixedT(language); });

export const toolbarLabels = {
  get boldLabel() { return translate.value($ => $.editor.bold); },
  get italicLabel() { return translate.value($ => $.editor.italic); },
  get strikethroughLabel() { return translate.value($ => $.editor.strike); },
  get codeLabel() { return translate.value($ => $.editor.inlineCode); },
  get latexLabel() { return translate.value($ => $.editor.inlineMath); },
  get linkLabel() { return translate.value($ => $.editor.insertLink); },
};

export function blockLabels(tasks: boolean) {
  const heading = (level: number) => ({
    get label() { return translate.value($ => $.editor.heading, { level }); },
  });
  return {
    textGroup: {
      get label() { return translate.value($ => $.editor.text); },
      text: { get label() { return translate.value($ => $.editor.paragraph); } },
      h1: heading(1), h2: heading(2), h3: heading(3),
      h4: heading(4), h5: heading(5), h6: heading(6),
      quote: { get label() { return translate.value($ => $.editor.quote); } },
      divider: { get label() { return translate.value($ => $.editor.divider); } },
    },
    listGroup: {
      get label() { return translate.value($ => $.properties.list); },
      bulletList: { get label() { return translate.value($ => $.editor.bullets); } },
      orderedList: { get label() { return translate.value($ => $.editor.ordered); } },
      taskList: tasks ? { get label() { return translate.value($ => $.editor.tasks); } } : null,
    },
    advancedGroup: {
      get label() { return translate.value($ => $.editor.advanced); },
      image: { get label() { return translate.value($ => $.editor.image); } },
      codeBlock: { get label() { return translate.value($ => $.editor.codeBlock); } },
      table: { get label() { return translate.value($ => $.editor.table); } },
      math: { get label() { return translate.value($ => $.editor.math); } },
    },
  };
}

export function codeLabels() {
  return {
    copyText: t($ => $.workspace.copy),
    searchPlaceholder: t($ => $.editor.searchLanguage),
    noResultText: t($ => $.editor.noLanguage),
    previewLabel: t($ => $.editor.diagramPreview),
    previewLoading: t($ => $.editor.loadingPreview),
  };
}

export function imageLabels() {
  return {
    inlineUploadButton: t($ => $.editor.uploadFile),
    blockUploadButton: t($ => $.editor.uploadFile),
    blockConfirmButton: t($ => $.dialogs.ok),
    inlineUploadPlaceholderText: t($ => $.editor.upload),
    blockUploadPlaceholderText: t($ => $.editor.pasteImage),
    blockCaptionPlaceholderText: t($ => $.editor.imageCaption),
  };
}

export function updateCrepeLanguage(ctx: Ctx) {
  // Crepe bundles its own copy of the placeholder slice. Use its registered
  // name, as Crepe does for CodeMirrorThemeCtx across bundle entry points.
  ctx.update<PlaceholderFeatureConfig, 'placeholderConfigCtx'>('placeholderConfigCtx', prev => ({ ...prev, text: t($ => $.editor.placeholder) }));
  ctx.update(codeBlockConfig.key, prev => ({ ...prev, ...codeLabels() }));
  ctx.update(linkTooltipConfig.key, prev => ({ ...prev, inputPlaceholder: t($ => $.editor.pasteLink) }));
  const labels = imageLabels();
  ctx.update(imageBlockConfig.key, prev => ({
    ...prev, uploadButton: labels.blockUploadButton, confirmButton: labels.blockConfirmButton,
    uploadPlaceholderText: labels.blockUploadPlaceholderText, captionPlaceholderText: labels.blockCaptionPlaceholderText,
  }));
  ctx.update(inlineImageConfig.key, prev => ({
    ...prev, uploadButton: labels.inlineUploadButton, uploadPlaceholderText: labels.inlineUploadPlaceholderText,
  }));
  const view = ctx.get(editorViewCtx);
  view.updateState(view.state);
}
