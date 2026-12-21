import { useTranslation } from 'react-i18next';
import { t, locale } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { Markdown, type MarkdownComponents } from '@astryxdesign/core/Markdown';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { SideNavItem } from '@astryxdesign/core/SideNav';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { ArrowDownTrayIcon, ArrowPathIcon, ArrowRightIcon, CheckCircleIcon } from '@heroicons/react/24/outline';
import { version } from '../../../../package.json';
import { isTauriRuntime, openExternalLink } from '../lib/tauri';
import { useEditorStore } from '../store/useEditorStore';
import {
  cancelInstall, checkForUpdate, downloadUpdate, installUpdate, lastChecked,
  scheduleUpdates, useUpdateStore, type UpdateState,
} from '../store/useUpdateStore';

function showUpdates() {
  const editor = useEditorStore.getState();
  editor.setSettingsSearchQuery('');
  editor.setActiveSettingsSection('updates');
}

export function releaseUrl(tag: string) {
  return 'https://github.com/AceGain/md-kit/releases/tag/v' + encodeURIComponent(tag);
}

// Release notes are remote input. Keep formatting but skip embedded media and arbitrary links.
const noteComponents: MarkdownComponents = {
  image: ({ alt }) => <Text>{alt}</Text>,
  link: ({ children }) => <Text>{children}</Text>,
};

function percent(received: number, total: number) {
  return Math.min(100, Math.floor(received * 100 / total));
}

function DownloadRing({ value }: { value: number }) {
  return (
    <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="10" cy="10" r="8" opacity="0.2" />
      <circle cx="10" cy="10" r="8" pathLength="100" strokeDasharray={`${value} 100`} transform="rotate(-90 10 10)" />
    </svg>
  );
}

export function SidebarUpdate() {
  const { t } = useTranslation();
  const status = useUpdateStore();
  if (status.phase === 'available') {
    return <SideNavItem label={t($ => $.updates.available)} icon={ArrowDownTrayIcon} onClick={showUpdates} />;
  }
  if (status.phase === 'retry') {
    return status.retryAt
      ? <SideNavItem label={t($ => $.updates.waiting)} icon={ArrowPathIcon} onClick={showUpdates} />
      : <SideNavItem label={t($ => $.updates.retryDownload)} icon={ArrowPathIcon} onClick={() => void downloadUpdate()} />;
  }
  if (status.phase === 'downloading' || status.phase === 'verifying') {
    const value = status.phase === 'downloading' && status.total ? percent(status.received, status.total) : null;
    return (
      <SideNavItem
        label={status.phase === 'verifying' ? t($ => $.updates.verifying) : t($ => $.updates.downloading)}
        icon={value === null ? <Spinner size="md" /> : <DownloadRing value={value} />}
        endContent={value !== null && <Text type="supporting" color="secondary">{value}%</Text>}
        onClick={showUpdates}
      />
    );
  }
  if (status.phase !== 'ready' && status.phase !== 'confirm' && status.phase !== 'installing') return null;
  return (
    <SideNavItem
      label={t($ => $.updates.restart)}
      icon={ArrowPathIcon}
      endContent={<Icon icon={ArrowRightIcon} size="sm" />}
      style={{ backgroundColor: 'var(--color-accent-muted)' }}
      onClick={() => void installUpdate()}
    />
  );
}

export function UpdateNotifications() {
  const { t } = useTranslation();
  const showToast = useToast();
  const status = useUpdateStore(s => s.phase === 'confirm' || s.phase === 'installing' ? s : null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (import.meta.env.PROD && isTauriRuntime()) return scheduleUpdates();
  }, []);
  useEffect(() => useUpdateStore.subscribe((next, previous) => {
    const key = 'messageKey' in next && next.messageKey;
    if (previous.phase === 'installing' && key) {
      showToast({ body: t($ => $.updates[key]), uniqueID: 'install-feedback' });
    }
  }), [showToast, t]);
  useEffect(() => {
    if (status?.phase !== 'installing') {
      setBusy(false);
      return;
    }
    const timer = setTimeout(() => setBusy(true), 250);
    return () => clearTimeout(timer);
  }, [status]);

  if (!status) return null;
  const confirm = status.phase === 'confirm';
  const title = confirm ? t($ => $.updates.saveConfirm) : t($ => $.updates.preparing);
  return (
    <Dialog isOpen aria-label={title} purpose="required" onOpenChange={open => { if (!open) cancelInstall(); }}>
      <VStack gap={4} padding={4}>
        <Heading level={3}>{title}</Heading>
        {confirm ? (
          <>
            <Text>{t($ => $.updates.unsaved, { count: status.names.length })}</Text>
            <VStack gap={1} style={{ maxHeight: '35vh', overflowY: 'auto' }}>
              {status.names.map((name, i) => <Text key={i} style={{ overflowWrap: 'anywhere' }}>• {name}</Text>)}
            </VStack>
            <HStack gap={2} hAlign="end">
              <Button label={t($ => $.dialogs.cancel)} variant="secondary" onClick={cancelInstall} />
              <Button variant="primary" label={t($ => $.updates.saveRestart)} onClick={() => void installUpdate(true)} />
            </HStack>
          </>
        ) : busy ? <ProgressBar label={t($ => $.updates.restartHint)} isIndeterminate /> : null}
      </VStack>
    </Dialog>
  );
}

function description(status: UpdateState) {
  if (!isTauriRuntime()) return t($ => $.updates.desktop);
  switch (status.phase) {
    case 'idle': return t($ => $.updates.source);
    case 'checking': return t($ => $.updates.checking);
    case 'current': return t($ => $.updates.current);
    case 'error':
    case 'installed': return t($ => $.updates[status.messageKey]);
    case 'downloading': return t($ => $.updates.progress, { version: status.update.version });
    case 'verifying': return t($ => $.updates.verifying);
    case 'retry': return status.retryAt
      ? t($ => $.updates.retryAt, { time: new Date(status.retryAt).toLocaleTimeString(locale()) })
      : t($ => $.updates.failed);
    case 'available': return t($ => $.updates.found, { version: status.update.version });
    default: return t($ => $.updates.ready, { version: status.update.version });
  }
}

function UpdateAction({ status }: { status: UpdateState }) {
  const { t } = useTranslation();
  switch (status.phase) {
    case 'available':
    case 'retry':
      return <Button variant="primary" label={status.phase === 'retry' ? t($ => $.updates.retry) : t($ => $.updates.download)} size="sm" onClick={() => void downloadUpdate()} />;
    case 'ready':
      return <Button variant="primary" label={t($ => $.updates.restart)} size="sm" onClick={() => void installUpdate()} />;
    case 'idle':
    case 'checking':
    case 'current':
    case 'error':
      return <Button label={t($ => $.updates.check)} variant="secondary" size="sm" isDisabled={!isTauriRuntime() || status.phase === 'checking'}
        isLoading={status.phase === 'checking'} onClick={() => void checkForUpdate()} />;
    default: return null;
  }
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function UpdateSettings() {
  const { t } = useTranslation();
  const status = useUpdateStore();
  const automatic = useEditorStore((s) => s.settings.checkUpdatesOnStartup);
  const autoDownload = useEditorStore((s) => s.settings.autoDownloadUpdates);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const desktop = isTauriRuntime();
  const pending = 'update' in status ? status.update : null;
  const checked = lastChecked();
  const detail = status.phase === 'ready' ? t($ => $.updates[status.messageKey ?? 'complete'])
    : checked && !pending ? t($ => $.updates.checked, { checked }) : null;

  return (
    <VStack gap={6}>
      <Heading level={2}>{t($ => $.settings.updates)}</Heading>
      <HStack gap={3} vAlign="center">
        <Avatar src="/icon.svg" alt="MD Kit" size="lg" shape="rounded" tooltip={false} />
        <VStack gap={0.5}>
          <Heading level={3}>MD Kit</Heading>
          <Text type="supporting" color="secondary">{t($ => $.updates.version)} {version}</Text>
        </VStack>
      </HStack>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={3}>
          <VStack gap={1}>
            <HStack gap={1} vAlign="center">
              {(status.phase === 'ready' || status.phase === 'current') && <Icon icon={CheckCircleIcon} size="sm" color="success" />}
              <Text weight="semibold">{description(status)}</Text>
            </HStack>
            {detail && <Text type="supporting" color="secondary">{detail}</Text>}
          </VStack>
          <UpdateAction status={status} />
        </HStack>
        {status.phase === 'downloading' && (
          <ProgressBar
            label={t($ => $.updates.downloaded, { value: megabytes(status.received) }) + (status.total ? ` / ${megabytes(status.total)} MB` : '')}
            value={status.received}
            max={status.total || 1}
            isIndeterminate={!status.total}
            hasValueLabel
            formatValueLabel={(value, max) => `${percent(value, max)}%`}
          />
        )}
      </VStack>
      {pending && (
        <>
          <Divider />
          <VStack gap={3}>
            <Heading level={3}>{t($ => $.updates.notes)}</Heading>
            {pending.body && <Markdown density="compact" headingLevelStart={4} components={noteComponents}>{pending.body}</Markdown>}
            <Link href={releaseUrl(pending.version)} onClick={event => {
              event.preventDefault();
              void openExternalLink(releaseUrl(pending.version));
            }}>{t($ => $.updates.changelog)}</Link>
          </VStack>
        </>
      )}
      <VStack gap={0}>
        <Divider />
        <VStack paddingBlock={3}>
          <Switch label={t($ => $.updates.autoCheck)} description={t($ => $.updates.checkHint)}
            labelPosition="start" labelSpacing="spread" isDisabled={!desktop} value={automatic}
            onChange={enabled => updateSettings({ checkUpdatesOnStartup: enabled })} />
        </VStack>
        <Divider />
        <VStack paddingBlock={3}>
          <Switch label={t($ => $.updates.autoDownload)} description={t($ => $.updates.downloadHint)}
            labelPosition="start" labelSpacing="spread" isDisabled={!desktop || !automatic} value={autoDownload}
            onChange={enabled => updateSettings({ autoDownloadUpdates: enabled })} />
        </VStack>
        <Divider />
      </VStack>
    </VStack>
  );
}
