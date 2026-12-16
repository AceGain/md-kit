import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { ContextMenu, type ContextMenuOption } from '@astryxdesign/core/ContextMenu';

interface Props {
  scope: 'tree' | 'tabs';
  itemsFor: (id: string) => ContextMenuOption[] | undefined;
  children: ReactNode;
}

// Keep the TreeList and TabList rows intact for keyboard navigation, expansion
// and overflow measurement. Both components expose stable row IDs.
export function RowContextMenu({ scope, itemsFor, children }: Props) {
  const [id, setId] = useState<string>();
  const attribute = scope === 'tree' ? 'data-tree-id' : 'data-tab-value';
  function targetRow(event: SyntheticEvent<HTMLElement>) {
    const target = event.target;
    const row = target instanceof Element && !target.closest('[role="menu"]') && target.closest(`[${attribute}]`);
    const key = row && row.getAttribute(attribute);
    if (!key || !event.currentTarget.contains(row)) {
      if (event.type === 'contextmenu') event.stopPropagation();
      return;
    }
    setId(key);
  }
  return (
    <ContextMenu
      data-menu-scope={scope}
      label={scope === 'tree' ? '工作空间操作' : '标签页操作'}
      size="sm"
      menuWidth="14rem"
      style={{ maxHeight: '80dvh' }}
      items={id ? itemsFor(id) ?? [] : []}
      onTouchStartCapture={targetRow}
      onContextMenuCapture={targetRow}>
      {children}
    </ContextMenu>
  );
}
