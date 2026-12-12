import type { RefObject } from 'react';
import { LayoutPanel } from '@astryxdesign/core/Layout';
import { Outline, type OutlineItem } from '@astryxdesign/core/Outline';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Divider } from '@astryxdesign/core/Divider';
import type { OutlineHeading } from '../types/editor';

interface OutlinePanelProps {
  headings: OutlineHeading[];
  scrollContainerRef: RefObject<HTMLElement | null>;
  isSourceMode: boolean;
}

export function OutlinePanel({
  headings,
  scrollContainerRef,
  isSourceMode,
}: OutlinePanelProps) {
  const outlineItems: OutlineItem[] = headings.map((h) => ({
    id: h.id,
    label: h.label,
    level: h.level,
  }));

  return (
    <LayoutPanel
      hasDivider
      width={232}
      label="文档大纲"
      role="complementary"
      padding={4}>
      <VStack gap={3}>
        <Text type="supporting" weight="semibold" color="secondary">
          大纲 ({headings.length})
        </Text>
        <Divider />
        {outlineItems.length === 0 ? (
          <Text type="supporting" color="secondary">
            当前文档尚无标题，输入 # 标题 即可自动生成大纲。
          </Text>
        ) : (
          <Outline
            label="文档目录大纲"
            items={outlineItems}
            density="compact"
            scrollContainerRef={scrollContainerRef}
            hasScrollOnClick={!isSourceMode}
          />
        )}
      </VStack>
    </LayoutPanel>
  );
}
