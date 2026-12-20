import { useEffect, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Selector } from '@astryxdesign/core/Selector';
import { Check } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { families, type Family, type Syntax } from '../themes/preferences';
import { themes, useAppearance } from '../themes/registry';

const ids = Object.keys(families) as Family[];
const cancelPreview = () => useEditorStore.setState({ themePreview: undefined });

function Thumbnail({ id }: { id: Family }) {
  const tokens = themes[id].tokens;
  const accent = tokens['--color-accent'];
  const ink = tokens['--color-text-primary'];
  const muted = tokens['--color-background-muted'];
  return (
    <svg aria-hidden="true" viewBox="0 0 180 78" width="100%" style={{ borderRadius: 'var(--radius-inner)' }}>
      <rect width="180" height="78" fill={tokens['--color-background-surface']} />
      <path d="M0 0H43V78H0ZM43 0H180V13H43Z" fill={muted} />
      <path d="M9 7h3m5 0h3m5 0h3" stroke={accent} strokeWidth="3" strokeLinecap="round" />
      <rect x="4" y="20" width="35" height="10" rx="3" fill={accent} opacity=".2" />
      <path d="M10 25h23" stroke={accent} strokeWidth="3" />
      <path d="M10 37h18m-18 10h22m-22 10h15M57 37h104M57 44h79" stroke={ink} strokeOpacity=".46" strokeWidth="3" />
      <path d="M57 24h52" stroke={ink} strokeWidth="6" />
      <rect x="57" y="53" width="104" height="16" rx="3" fill={muted} />
      <path d="M64 61h14m6 0h22" stroke={accent} strokeWidth="4" />
      <path d="M112 61h31" stroke={ink} strokeWidth="4" strokeOpacity=".58" />
    </svg>
  );
}

export function ThemeSettings() {
  const { t } = useTranslation();
  const settings = useEditorStore(s => s.settings);
  const update = useEditorStore(s => s.updateSettings);
  const { mode, family } = useAppearance();
  const saved = settings.theme;
  useEffect(() => cancelPreview, [mode]);

  function preview(event: KeyboardEvent<HTMLElement>, id: Family) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelPreview();
      event.currentTarget.parentElement?.querySelector<HTMLElement>('[data-family="' + saved + '"]')?.focus();
      return;
    }
    const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1
      : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    const next = ids[(ids.indexOf(id) + direction + ids.length) % ids.length];
    useEditorStore.setState({ themePreview: next });
    event.currentTarget.parentElement?.querySelector<HTMLElement>('[data-family="' + next + '"]')?.focus();
  }

  return (
    <VStack gap={3}>
      <VStack gap={0.5}>
        <Text type="body" weight="semibold">{t($ => $.settings.theme)}</Text>
        <Text type="supporting" color="secondary">{t($ => $.settings.themeHint)}</Text>
      </VStack>
      <HStack gap={3} role="group" aria-label={t($ => $.settings.theme)}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) cancelPreview(); }}>
        {ids.map(id => (
          <VStack key={id} as="button" className="mdkit-theme-choice" data-family={id}
            aria-pressed={id === saved} data-preview={id === family} gap={2}
            tabIndex={id === family ? 0 : -1}
            onKeyDown={e => preview(e, id)}
            onClick={() => {
              cancelPreview();
              update({ theme: id });
            }}>
            <Thumbnail id={id} />
            <HStack gap={1} hAlign="center" vAlign="center">
              {id === saved && <Check size="1em" aria-hidden />}
              <Text weight="semibold">{families[id]}</Text>
            </HStack>
          </VStack>
        ))}
      </HStack>
      <HStack hAlign="between" vAlign="center" gap={3}>
        <VStack gap={0.5}>
          <Text weight="semibold">{t($ => $.settings.syntaxTheme)}</Text>
          <Text type="supporting" color="secondary">{t($ => $.settings.syntaxHint)}</Text>
        </VStack>
        <Selector label={t($ => $.settings.syntaxTheme)} isLabelHidden value={settings.syntaxTheme}
          options={[{ value: 'auto', label: t($ => $.settings.followTheme) },
            { value: 'github', label: 'GitHub' }, { value: 'solarized', label: 'Solarized' },
            { value: 'one', label: mode === 'dark' ? 'One Dark' : 'One Light' }]}
          onChange={syntaxTheme => update({ syntaxTheme: syntaxTheme as Syntax })} />
      </HStack>
    </VStack>
  );
}
