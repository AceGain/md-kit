import { useTranslation } from 'react-i18next';
import { memo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { CodeBracketIcon, EyeIcon, ViewColumnsIcon } from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';

export const ViewModeSwitch = memo(function ViewModeSwitch({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const modes = [
    { value: 'wysiwyg', label: t($ => $.editor.preview), tooltip: t($ => $.editor.previewHint), icon: EyeIcon },
    { value: 'split', label: t($ => $.editor.split), tooltip: t($ => $.editor.splitHint), icon: ViewColumnsIcon },
    { value: 'source', label: t($ => $.editor.source), tooltip: t($ => $.editor.sourceHint), icon: CodeBracketIcon },
  ] as const;

  const viewMode = useEditorStore((s) => s.viewMode);
  const setViewMode = useEditorStore((s) => s.setViewMode);

  return (
    <HStack gap={0} vAlign="center" role="group" aria-label={t($ => $.editor.viewMode)} className="mdkit-view-mode-group">
      {modes.map((mode) => {
        const active = viewMode === mode.value;
        return (
          <Button
            key={mode.value}
            className={active ? 'mdkit-view-mode-btn is-active' : 'mdkit-view-mode-btn'}
            label={mode.label}
            tooltip={mode.tooltip}
            isIconOnly={compact}
            variant={active ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={active}
            icon={<Icon icon={mode.icon} size="sm" />}
            onClick={() => setViewMode(mode.value)}
          />
        );
      })}
    </HStack>
  );
});
