import { memo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { CodeBracketIcon, EyeIcon, ViewColumnsIcon } from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';

const modes = [
  { value: 'wysiwyg', label: '预览', tooltip: '所见即所得预览', icon: EyeIcon },
  { value: 'split', label: '分屏', tooltip: '分屏同时预览', icon: ViewColumnsIcon },
  { value: 'source', label: '源码', tooltip: '纯源码模式', icon: CodeBracketIcon },
] as const;

export const ViewModeSwitch = memo(function ViewModeSwitch({ compact = false }: { compact?: boolean }) {
  const viewMode = useEditorStore((s) => s.viewMode);
  const setViewMode = useEditorStore((s) => s.setViewMode);

  return (
    <HStack gap={0} vAlign="center" role="group" aria-label="编辑视图模式" className="mdkit-view-mode-group">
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
