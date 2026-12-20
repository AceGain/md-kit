import { Children, Fragment, type ReactNode } from 'react';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';

export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack as="section" aria-label={title} gap={0}>
      <Heading level={3}>{title}</Heading>
      {Children.toArray(children).map((child, index) => (
        <Fragment key={index}>
          {index > 0 && <Divider />}
          <VStack paddingBlock={3} gap={2}>{child}</VStack>
        </Fragment>
      ))}
    </VStack>
  );
}

export function SettingRow({ label, hint, children }: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <HStack hAlign="between" vAlign="center" gap={4}>
      <VStack gap={0.5}>
        <Text type="body" weight="semibold">{label}</Text>
        {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      </VStack>
      {children}
    </HStack>
  );
}
