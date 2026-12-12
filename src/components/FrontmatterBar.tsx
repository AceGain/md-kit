import { memo, useMemo, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  TrashIcon,
  TagIcon,
} from '@heroicons/react/24/outline';
import {
  parseFrontmatter,
  serializeFrontmatter,
  type ParsedFrontmatter,
} from '../lib/frontmatter';

interface FrontmatterBarProps {
  markdown: string;
  parsedDoc?: ParsedFrontmatter;
  onChange: (nextMarkdown: string) => void;
}

function formatValueForInput(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function parseInputToValue(key: string, input: string, prev: unknown): unknown {
  const trimmed = input.trim();
  if (Array.isArray(prev) || key.toLowerCase() === 'tags') {
    return trimmed
      ? trimmed
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  return input;
}

export const FrontmatterBar = memo(function FrontmatterBar({
  markdown,
  parsedDoc,
  onChange,
}: FrontmatterBarProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');

  const parsed = useMemo(
    () => parsedDoc ?? parseFrontmatter(markdown),
    [parsedDoc, markdown],
  );
  const entries = Object.entries(parsed.data);

  const commitData = (nextData: Record<string, unknown> | null) => {
    const nextMarkdown = serializeFrontmatter(nextData, parsed.body);
    onChange(nextMarkdown);
  };

  const handleUpdateField = (key: string, nextStr: string) => {
    const nextData = {
      ...parsed.data,
      [key]: parseInputToValue(key, nextStr, parsed.data[key]),
    };
    commitData(nextData);
  };

  const handleDeleteField = (key: string) => {
    const nextData = { ...parsed.data };
    delete nextData[key];
    commitData(Object.keys(nextData).length > 0 ? nextData : null);
  };

  const handleAddField = () => {
    const key = newKey.trim();
    if (!key) return;
    const nextData = {
      ...parsed.data,
      [key]: parseInputToValue(key, newValue, undefined),
    };
    commitData(nextData);
    setNewKey('');
    setNewValue('');
    setIsAdding(false);
    setIsExpanded(true);
  };

  if (!parsed.hasFrontmatter && !isAdding) {
    return (
      <HStack hAlign="end" padding={0}>
        <Button
          label="添加 YAML Frontmatter"
          variant="ghost"
          size="sm"
          icon={<Icon icon={TagIcon} size="xsm" />}
          onClick={() => {
            setIsAdding(true);
            setIsExpanded(true);
          }}
        />
      </HStack>
    );
  }

  return (
    <Card variant="muted" padding={3}>
      <VStack gap={2}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Button
            label={`YAML Frontmatter (${entries.length})`}
            variant="ghost"
            size="sm"
            icon={
              <Icon
                icon={isExpanded ? ChevronDownIcon : ChevronRightIcon}
                size="xsm"
              />
            }
            onClick={() => setIsExpanded((v) => !v)}
          />
          <HStack gap={1} vAlign="center">
            {!isExpanded &&
              entries.slice(0, 3).map(([k, v]) => (
                <Token
                  key={k}
                  label={`${k}: ${formatValueForInput(v).slice(0, 20)}`}
                />
              ))}
            <IconButton
              label="添加属性"
              tooltip="添加属性"
              variant="ghost"
              size="sm"
              icon={<Icon icon={PlusIcon} size="xsm" />}
              onClick={() => {
                setIsExpanded(true);
                setIsAdding((v) => !v);
              }}
            />
          </HStack>
        </HStack>

        {parsed.parseError && (
          <Text type="supporting" color="accent">
            YAML 解析提示：{parsed.parseError}（可在源码模式下修复）
          </Text>
        )}

        {isExpanded && (
          <>
            <Divider />
            <VStack gap={2}>
              {entries.map(([key, value]) => (
                <HStack key={key} gap={2} vAlign="center">
                  <StackItem style={{ width: 120, flexShrink: 0 }}>
                    <Text type="supporting" weight="medium" color="secondary" maxLines={1}>
                      {key}
                    </Text>
                  </StackItem>
                  <StackItem size="fill">
                    <TextInput
                      label={key}
                      isLabelHidden
                      size="sm"
                      width="100%"
                      value={formatValueForInput(value)}
                      onChange={(val) => handleUpdateField(key, val)}
                      placeholder={
                        key.toLowerCase() === 'tags'
                          ? '逗号分隔，如: Markdown, 笔记'
                          : '输入属性值'
                      }
                    />
                  </StackItem>
                  <IconButton
                    label={`删除 ${key}`}
                    tooltip="删除属性"
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={TrashIcon} size="xsm" />}
                    onClick={() => handleDeleteField(key)}
                  />
                </HStack>
              ))}

              {isAdding && (
                <HStack gap={2} vAlign="center">
                  <StackItem style={{ width: 120, flexShrink: 0 }}>
                    <TextInput
                      label="属性名"
                      isLabelHidden
                      size="sm"
                      width="100%"
                      placeholder="属性名 (如 tags)"
                      value={newKey}
                      onChange={setNewKey}
                    />
                  </StackItem>
                  <StackItem size="fill">
                    <TextInput
                      label="属性值"
                      isLabelHidden
                      size="sm"
                      width="100%"
                      placeholder="属性值"
                      value={newValue}
                      onChange={setNewValue}
                    />
                  </StackItem>
                  <Button
                    label="添加"
                    variant="primary"
                    size="sm"
                    onClick={handleAddField}
                  />
                  <Button
                    label="取消"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAdding(false)}
                  />
                </HStack>
              )}
            </VStack>
          </>
        )}
      </VStack>
    </Card>
  );
});
