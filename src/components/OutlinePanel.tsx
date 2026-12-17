import { useTranslation } from 'react-i18next';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Outline, type OutlineItem } from '@astryxdesign/core/Outline';
import { StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useEditorStore } from '../store/useEditorStore';
import type { OutlineHeading } from '../types/editor';

interface OutlinePanelProps {
  documentTitle: string;
  headings: OutlineHeading[];
  onSelectHeading: (heading: OutlineHeading, index: number) => void;
}

export const OutlinePanel = memo(function OutlinePanel({
  documentTitle,
  headings,
  onSelectHeading,
}: OutlinePanelProps) {
  const { t } = useTranslation();
  const activeId = useEditorStore((s) => s.activeHeadingId);
  const outlineScrollRef = useRef<HTMLElement | null>(null);
  const outlineNavRef = useRef<HTMLElement | null>(null);

  // Normalize heading levels relative to the highest heading in the document so
  // H1 and H2 have distinct indentation (Astryx Outline maps levels 1 and 2 to
  // the same indent by default).
  const outlineItems: OutlineItem[] = useMemo(() => {
    if (headings.length === 0) return [];
    const minLevel = headings.reduce(
      (min, h) => (h.level < min ? h.level : min),
      6,
    );
    return headings.map((h) => ({
      id: h.id,
      label: h.label,
      level: Math.min(5, h.level - minLevel + 2),
    }));
  }, [headings]);

  const resolvedActiveId = useMemo(() => {
    if (headings.length === 0) return undefined;
    if (activeId && headings.some((h) => h.id === activeId)) {
      return activeId;
    }
    return headings[0].id;
  }, [activeId, headings]);

  // Attach full heading text as native tooltip for truncated outline items
  useEffect(() => {
    const nav = outlineNavRef.current;
    if (!nav) return;
    const links = nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]');
    links.forEach((link, idx) => {
      const label = headings[idx]?.label;
      if (label && link.title !== label) {
        link.title = label;
      }
    });
  }, [headings]);

  // Keep the active outline item comfortably visible inside ONLY the outline's
  // own independent scroll box.
  useEffect(() => {
    const nav = outlineNavRef.current;
    const scrollBox = outlineScrollRef.current;
    if (!nav || !scrollBox || !resolvedActiveId) return;
    if (scrollBox.scrollHeight <= scrollBox.clientHeight) return;
    const activeLink = nav.querySelector<HTMLElement>('a[aria-current="location"]');
    if (!activeLink) return;

    const boxRect = scrollBox.getBoundingClientRect();
    const linkRect = activeLink.getBoundingClientRect();
    if (linkRect.top < boxRect.top + 8) {
      scrollBox.scrollTop += linkRect.top - boxRect.top - 12;
    } else if (linkRect.bottom > boxRect.bottom - 8) {
      scrollBox.scrollTop += linkRect.bottom - boxRect.bottom + 12;
    }
  }, [resolvedActiveId]);

  const selectById = useCallback(
    (id: string) => {
      const idx = headings.findIndex((h) => h.id === id);
      if (idx < 0) return;
      onSelectHeading(headings[idx], idx);
    },
    [headings, onSelectHeading],
  );

  const handleOutlineClickCapture = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.length <= 1) return;

      event.preventDefault();
      event.stopPropagation();
      selectById(href.slice(1));
    },
    [selectById],
  );

  const handleOutlineKeyDownCapture = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') {
        return;
      }
      if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.length <= 1) return;

      event.preventDefault();
      event.stopPropagation();
      selectById(href.slice(1));
    },
    [selectById],
  );

  return (
    <VStack
      as="section"
      aria-label={t($ => $.common.outline)}
      gap={2}
      className="mdkit-outline-inner">
      <Text type="supporting" weight="semibold" color="secondary" maxLines={1} style={{ flexShrink: 0 }}>
        {documentTitle}
      </Text>
      <StackItem
        ref={outlineScrollRef}
        size="fill"
        isScrollable
        role="region"
        aria-label={t($ => $.editor.outlineList)}
        className="mdkit-outline-scroll">
        {outlineItems.length === 0 ? (
          <Text type="supporting" color="secondary">
            {t($ => $.editor.noHeadings)}</Text>
        ) : (
          <Outline
            ref={outlineNavRef}
            label={t($ => $.editor.outline)}
            items={outlineItems}
            activeId={resolvedActiveId}
            density="compact"
            hasScrollOnClick={false}
            onClickCapture={handleOutlineClickCapture}
            onKeyDownCapture={handleOutlineKeyDownCapture}
          />
        )}
      </StackItem>
    </VStack>
  );
});
