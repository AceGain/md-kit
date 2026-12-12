import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { LayoutPanel } from '@astryxdesign/core/Layout';
import { Outline, type OutlineItem } from '@astryxdesign/core/Outline';
import { StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Divider } from '@astryxdesign/core/Divider';
import type { OutlineHeading } from '../types/editor';

interface OutlinePanelProps {
  headings: OutlineHeading[];
  scrollContainer: HTMLElement | null;
  activeTabId: string | null;
  isSourceMode: boolean;
  onSourceHeadingClick?: (line: number) => void;
}

const HEADING_SELECTOR =
  '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6';

function resolveHeadingElement(
  heading: OutlineHeading,
  index: number,
  container: HTMLElement,
): HTMLElement | null {
  const byId = document.getElementById(heading.id);
  if (byId && container.contains(byId)) {
    return byId;
  }
  const all = container.querySelectorAll<HTMLElement>(HEADING_SELECTOR);
  return all[index] ?? null;
}

export function OutlinePanel({
  headings,
  scrollContainer,
  activeTabId,
  isSourceMode,
  onSourceHeadingClick,
}: OutlinePanelProps) {
  const [activeId, setActiveId] = useState<string>('');
  const outlineNavRef = useRef<HTMLElement | null>(null);
  const suppressSpyUntilRef = useRef<number>(0);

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

  // Reset active heading when switching tabs
  useEffect(() => {
    suppressSpyUntilRef.current = 0;
    setActiveId(headings[0]?.id ?? '');
  }, [activeTabId]);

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

  // Keep the active outline item visible inside long scrollable outline lists
  useEffect(() => {
    const nav = outlineNavRef.current;
    if (!nav || !resolvedActiveId) return;
    const activeLink = nav.querySelector<HTMLElement>('a[aria-current="location"]');
    activeLink?.scrollIntoView({ block: 'nearest' });
  }, [resolvedActiveId]);

  // Reliable scroll-spy bound directly to the live scroll container
  useEffect(() => {
    if (!scrollContainer || isSourceMode || headings.length === 0) return;

    let frameId = 0;

    const computeActive = () => {
      frameId = 0;
      if (Date.now() < suppressSpyUntilRef.current) return;

      if (scrollContainer.scrollTop <= 4) {
        setActiveId((prev) => (prev === headings[0].id ? prev : headings[0].id));
        return;
      }

      const atBottom =
        scrollContainer.scrollTop + scrollContainer.clientHeight >=
        scrollContainer.scrollHeight - 4;
      if (atBottom) {
        const lastId = headings[headings.length - 1].id;
        setActiveId((prev) => (prev === lastId ? prev : lastId));
        return;
      }

      const activationLine = scrollContainer.getBoundingClientRect().top + 40;
      let nextId = headings[0].id;

      for (let i = 0; i < headings.length; i += 1) {
        const el = resolveHeadingElement(headings[i], i, scrollContainer);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= activationLine) {
          nextId = headings[i].id;
        } else {
          break;
        }
      }

      setActiveId((prev) => (prev === nextId ? prev : nextId));
    };

    const scheduleCompute = () => {
      if (frameId === 0) {
        frameId = requestAnimationFrame(computeActive);
      }
    };

    const releaseSuppression = () => {
      suppressSpyUntilRef.current = 0;
    };

    scheduleCompute();
    scrollContainer.addEventListener('scroll', scheduleCompute, { passive: true });
    scrollContainer.addEventListener('wheel', releaseSuppression, { passive: true });
    scrollContainer.addEventListener('touchmove', releaseSuppression, { passive: true });
    scrollContainer.addEventListener('pointerdown', releaseSuppression, { passive: true });
    window.addEventListener('resize', scheduleCompute, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleCompute);
      const firstChild = scrollContainer.firstElementChild;
      if (firstChild) {
        resizeObserver.observe(firstChild);
      }
      resizeObserver.observe(scrollContainer);
    }

    return () => {
      if (frameId !== 0) cancelAnimationFrame(frameId);
      scrollContainer.removeEventListener('scroll', scheduleCompute);
      scrollContainer.removeEventListener('wheel', releaseSuppression);
      scrollContainer.removeEventListener('touchmove', releaseSuppression);
      scrollContainer.removeEventListener('pointerdown', releaseSuppression);
      window.removeEventListener('resize', scheduleCompute);
      resizeObserver?.disconnect();
    };
  }, [scrollContainer, isSourceMode, headings]);

  const navigateToHeading = useCallback(
    (id: string) => {
      const idx = headings.findIndex((h) => h.id === id);
      if (idx < 0) return;
      const heading = headings[idx];

      setActiveId(id);

      if (isSourceMode) {
        if (heading.line != null) {
          onSourceHeadingClick?.(heading.line);
        }
        return;
      }

      if (!scrollContainer) return;
      const targetEl = resolveHeadingElement(heading, idx, scrollContainer);
      if (!targetEl) return;

      suppressSpyUntilRef.current = Date.now() + 700;
      const containerRect = scrollContainer.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const nextTop =
        targetRect.top - containerRect.top + scrollContainer.scrollTop - 24;

      scrollContainer.scrollTo({
        top: Math.max(0, nextTop),
        behavior: 'smooth',
      });
    },
    [headings, isSourceMode, onSourceHeadingClick, scrollContainer],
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
      navigateToHeading(href.slice(1));
    },
    [navigateToHeading],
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
      navigateToHeading(href.slice(1));
    },
    [navigateToHeading],
  );

  return (
    <LayoutPanel
      hasDivider
      width={240}
      label="文档大纲"
      role="complementary"
      padding={4}
      isScrollable={false}>
      <VStack height="100%" gap={3}>
        <VStack gap={3}>
          <Text type="supporting" weight="semibold" color="secondary">
            大纲 ({headings.length})
          </Text>
          <Divider />
        </VStack>
        <StackItem size="fill" isScrollable>
          {outlineItems.length === 0 ? (
            <Text type="supporting" color="secondary">
              当前文档尚无标题，输入 # 标题 即可自动生成大纲。
            </Text>
          ) : (
            <Outline
              ref={outlineNavRef}
              label="文档目录大纲"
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
    </LayoutPanel>
  );
}
