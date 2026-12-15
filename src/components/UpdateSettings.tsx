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
import { version } from '../../package.json';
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
  const status = useUpdateStore();
  if (status.phase === 'available') {
    return <SideNavItem label="发现新版本" icon={ArrowDownTrayIcon} onClick={showUpdates} />;
  }
  if (status.phase === 'retry') {
    return status.retryAt
      ? <SideNavItem label="等待重试" icon={ArrowPathIcon} onClick={showUpdates} />
      : <SideNavItem label="重新下载更新" icon={ArrowPathIcon} onClick={() => void downloadUpdate()} />;
  }
  if (status.phase === 'downloading' || status.phase === 'verifying') {
    const value = status.phase === 'downloading' && status.total ? percent(status.received, status.total) : null;
    return (
      <SideNavItem
        label={status.phase === 'verifying' ? '正在校验更新' : '正在下载更新'}
        icon={value === null ? <Spinner size="md" /> : <DownloadRing value={value} />}
        endContent={value !== null && <Text type="supporting" color="secondary">{value}%</Text>}
        onClick={showUpdates}
      />
    );
  }
  if (status.phase !== 'ready' && status.phase !== 'confirm' && status.phase !== 'installing') return null;
  return (
    <SideNavItem
      label="重启以更新"
      icon={ArrowPathIcon}
      endContent={<Icon icon={ArrowRightIcon} size="sm" />}
      style={{ backgroundColor: 'var(--color-accent-muted)' }}
      onClick={() => void installUpdate()}
    />
  );
}

export function UpdateNotifications() {
  const showToast = useToast();
  const status = useUpdateStore(s => s.phase === 'confirm' || s.phase === 'installing' ? s : null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (import.meta.env.PROD && isTauriRuntime()) return scheduleUpdates();
  }, []);
  useEffect(() => useUpdateStore.subscribe((next, previous) => {
    if (previous.phase === 'installing' && 'message' in next && next.message) {
      showToast({ body: next.message, uniqueID: 'install-feedback' });
    }
  }), [showToast]);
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
  const title = confirm ? '重启前保存更改？' : '正在准备安装更新';
  return (
    <Dialog isOpen aria-label={title} purpose="required" onOpenChange={open => { if (!open) cancelInstall(); }}>
      <VStack gap={4} padding={4}>
        <Heading level={3}>{title}</Heading>
        {confirm ? (
          <>
            <Text>有 {status.names.length} 个文档尚未保存。</Text>
            <VStack gap={1} style={{ maxHeight: '35vh', overflowY: 'auto' }}>
              {status.names.map((name, i) => <Text key={i} style={{ overflowWrap: 'anywhere' }}>• {name}</Text>)}
            </VStack>
            <HStack gap={2} hAlign="end">
              <Button label="取消" variant="secondary" onClick={cancelInstall} />
              <Button variant="primary" label="全部保存并重启" onClick={() => void installUpdate(true)} />
            </HStack>
          </>
        ) : busy ? <ProgressBar label="安装完成后将自动重启 MD Kit" isIndeterminate /> : null}
      </VStack>
    </Dialog>
  );
}

function description(status: UpdateState) {
  if (!isTauriRuntime()) return '请在桌面应用中检查更新。';
  switch (status.phase) {
    case 'idle': return '从 GitHub Releases 获取正式版本';
    case 'checking': return '正在检查更新…';
    case 'current': return '已是最新版本';
    case 'error':
    case 'installed': return status.message;
    case 'downloading': return `正在下载 ${status.update.version}`;
    case 'verifying': return '正在校验更新';
    case 'retry': return status.retryAt
      ? `下载中断，将于 ${new Date(status.retryAt).toLocaleTimeString()} 自动重试`
      : '下载失败，请检查网络后重试。';
    case 'available': return `发现新版本 ${status.update.version}`;
    default: return `新版本 ${status.update.version} 已就绪`;
  }
}

function UpdateAction({ status }: { status: UpdateState }) {
  switch (status.phase) {
    case 'available':
    case 'retry':
      return <Button variant="primary" label={status.phase === 'retry' ? '重新下载' : '下载更新'} size="sm" onClick={() => void downloadUpdate()} />;
    case 'ready':
      return <Button variant="primary" label="重启以更新" size="sm" onClick={() => void installUpdate()} />;
    case 'idle':
    case 'checking':
    case 'current':
    case 'error':
      return <Button label="检查更新" variant="secondary" size="sm" isDisabled={!isTauriRuntime() || status.phase === 'checking'}
        isLoading={status.phase === 'checking'} onClick={() => void checkForUpdate()} />;
    default: return null;
  }
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export function UpdateSettings() {
  const status = useUpdateStore();
  const automatic = useEditorStore((s) => s.settings.checkUpdatesOnStartup);
  const autoDownload = useEditorStore((s) => s.settings.autoDownloadUpdates);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const desktop = isTauriRuntime();
  const pending = 'update' in status ? status.update : null;
  const checked = lastChecked();
  const detail = status.phase === 'ready' ? status.message || '重启应用后即可完成更新。'
    : checked && !pending ? `上次检查：${checked}` : null;

  return (
    <VStack gap={6}>
      <Heading level={2}>软件更新</Heading>
      <HStack gap={3} vAlign="center">
        <Avatar src="/icon.svg" alt="MD Kit" size="lg" shape="rounded" tooltip={false} />
        <VStack gap={0.5}>
          <Heading level={3}>MD Kit</Heading>
          <Text type="supporting" color="secondary">版本 {version}</Text>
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
            label={`已下载 ${megabytes(status.received)} MB` + (status.total ? ` / ${megabytes(status.total)} MB` : '')}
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
            <Heading level={3}>更新内容</Heading>
            {pending.body && <Markdown density="compact" headingLevelStart={4} components={noteComponents}>{pending.body}</Markdown>}
            <Link href={releaseUrl(pending.version)} onClick={event => {
              event.preventDefault();
              void openExternalLink(releaseUrl(pending.version));
            }}>查看完整更新日志 ↗</Link>
          </VStack>
        </>
      )}
      <VStack gap={0}>
        <Divider />
        <VStack paddingBlock={3}>
          <Switch label="自动检查更新" description="启动时检查一次，之后每 6 小时检查一次。"
            labelPosition="start" labelSpacing="spread" isDisabled={!desktop} value={automatic}
            onChange={enabled => updateSettings({ checkUpdatesOnStartup: enabled })} />
        </VStack>
        <Divider />
        <VStack paddingBlock={3}>
          <Switch label="自动下载更新" description="自动检查发现新版本后在后台下载，确认重启后再安装。"
            labelPosition="start" labelSpacing="spread" isDisabled={!desktop || !automatic} value={autoDownload}
            onChange={enabled => updateSettings({ autoDownloadUpdates: enabled })} />
        </VStack>
        <Divider />
      </VStack>
    </VStack>
  );
}
