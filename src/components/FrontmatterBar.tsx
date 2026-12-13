import { memo, useMemo, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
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
  editProperty,
  parseProperty,
  formatProperty,
  type ParsedFrontmatter,
} from '../lib/frontmatter';

interface FrontmatterBarProps {
  markdown: string;
  parsedDoc?: ParsedFrontmatter;
  onChange: (nextMarkdown: string) => void;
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

  const [draft, setDraft] = useState<{ key: string; input: string; invalid: boolean } | null>(null);
  const handleUpdateField = (key: string, input: string) => {
    try {
      const value = parseProperty(input, parsed.data[key]);
      onChange(editProperty(parsed, key, value));
      setDraft({ key, input, invalid: false });
    } catch {
      setDraft({ key, input, invalid: true });
    }
  };

  const handleAddField = () => {
    const key = newKey.trim();
    if (!key || parsed.parseError || Object.prototype.hasOwnProperty.call(parsed.data, key)) return;
    onChange(editProperty(parsed, key, parseProperty(newValue, undefined)));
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
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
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
            <IconButton
              label="添加属性"
              isDisabled={Boolean(parsed.parseError)}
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

        {isExpanded && !parsed.parseError && (
          <>
            <Divider />
            <VStack gap={2}>
              {entries.map(([key, value]) => (
                <HStack key={key} gap={2} vAlign="center" wrap="wrap"
                  onBlur={() => setDraft(null)}>
                  <StackItem style={{ flex: "0 1 7.5rem", minWidth: 0 }}>
                    <Text type="supporting" weight="medium" color="secondary" maxLines={1}>
                      {key}
                    </Text>
                  </StackItem>
                  <StackItem size="fill" style={{ flex: "1 1 10rem", minWidth: 0 }}>
                    <TextInput
                      label={key}
                      isLabelHidden
                      size="sm"
                      width="100%"
                      value={draft?.key === key ? draft.input : formatProperty(value)}
                      onChange={(val) => handleUpdateField(key, val)}
                      isReadOnly={typeof value === 'string' && value.includes('\n')}
                      status={draft?.key === key && draft.invalid
                        ? { type: 'error', message: '请输入原类型的 JSON 值，失焦后会恢复原值' }
                        : undefined}
                      placeholder="输入属性值"
                    />
                  </StackItem>
                  <IconButton
                    label={`删除 ${key}`}
                    tooltip="删除属性"
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={TrashIcon} size="xsm" />}
                    onClick={() => onChange(editProperty(parsed, key))}
                  />
                </HStack>
              ))}

              {isAdding && (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <StackItem style={{ flex: "0 1 7.5rem", minWidth: 0 }}>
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
                  <StackItem size="fill" style={{ flex: "1 1 10rem", minWidth: 0 }}>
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
                    isDisabled={!newKey.trim() || Object.prototype.hasOwnProperty.call(parsed.data, newKey.trim())}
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
