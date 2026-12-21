import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { Button } from '@astryxdesign/core/Button';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { isTauriRuntime, openFolderDialog } from '../lib/tauri';
import { integrationPath } from '../lib/integrationPath';
import { useEditorStore } from '../store/useEditorStore';

interface Integration {
  installed: boolean;
  executable: string;
  onPath: boolean;
  skillDir: string;
  skillInstalled: boolean;
  skillConflict: boolean;
}

export function AiSettings() {
  const { t } = useTranslation();
  const showToast = useToast();
  const [status, setStatus] = useState<Integration>();
  const [failed, setFailed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [root, setRoot] = useState(() => useEditorStore.getState().workspaces[0]?.path);
  const [revision, refresh] = useState(0);
  const desktop = isTauriRuntime();

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    setFailed(false);
    void invoke<Integration>('ai_integration').then(
      result => {
        if (active) setStatus({
          ...result,
          executable: integrationPath(result.executable),
          skillDir: integrationPath(result.skillDir),
        });
      },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [desktop, revision]);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      showToast({ body: t($ => $.settings.aiCopied), uniqueID: 'ai-copy' });
    } catch {
      showToast({ body: t($ => $.settings.aiCopyError), type: 'error', uniqueID: 'ai-copy' });
    }
  }

  async function chooseFolder() {
    try {
      const folder = await openFolderDialog();
      if (folder) setRoot(folder);
    } catch {
      showToast({ body: t($ => $.settings.aiError), type: 'error', uniqueID: 'ai-folder' });
    }
  }

  async function install() {
    setInstalling(true);
    try {
      await invoke('install_mdkit_skill');
      showToast({ body: t($ => $.settings.skillDone), uniqueID: 'skill-install' });
    } catch {
      showToast({ body: t($ => $.settings.skillError), type: 'error', uniqueID: 'skill-install' });
    } finally {
      refresh(n => n + 1);
      setInstalling(false);
    }
  }

  const config = status?.installed && root ? JSON.stringify({
    mcpServers: { mdkit: { command: status.executable, args: ['mcp', 'serve', '--root', integrationPath(root)] } },
  }, null, 2) : null;

  return (
    <VStack gap={6}>
      <HStack hAlign="between" vAlign="center">
        <Heading level={2}>{t($ => $.settings.ai)}</Heading>
        {desktop && <Button label={t($ => $.settings.aiRefresh)} variant="ghost" size="sm"
          onClick={() => refresh(n => n + 1)} />}
      </HStack>
      {!desktop ? <Text color="secondary">{t($ => $.settings.aiDesktop)}</Text>
        : failed ? <Text>{t($ => $.settings.aiError)}</Text>
        : !status ? <Text color="secondary">{t($ => $.settings.aiChecking)}</Text>
        : (
          <>
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <Heading level={3}>MD Kit CLI</Heading>
                <Text type="supporting" weight="semibold">{!status.installed
                  ? t($ => $.settings.cliMissing)
                  : status.onPath ? t($ => $.settings.cliReady) : t($ => $.settings.cliFullPath)}</Text>
              </HStack>
              <Text type="code" wordBreak="break-all">{status.executable}</Text>
              <Text color="secondary" type="supporting">{!status.installed
                ? t($ => $.settings.cliRepair)
                : status.onPath ? t($ => $.settings.cliHint) : t($ => $.settings.cliPathHint)}</Text>
              {status.installed && (
                <HStack>
                  <Button label={t($ => $.settings.cliCopy)} variant="secondary" size="sm"
                    onClick={() => void copy(status.executable)} />
                </HStack>
              )}
            </VStack>
            <Divider />
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <Heading level={3}>{t($ => $.settings.mcpTitle)}</Heading>
                <Button label={t($ => $.settings.mcpFolder)} variant="secondary" size="sm"
                  isDisabled={!status.installed} onClick={() => void chooseFolder()} />
              </HStack>
              <Text color="secondary" type="supporting">{t($ => $.settings.mcpHint)}</Text>
              {config && (
                <>
                  <CodeBlock code={config} language="json" size="sm" width="100%" isWrapped hasCopyButton={false} />
                  <HStack>
                    <Button label={t($ => $.settings.mcpCopy)} variant="secondary" size="sm"
                      onClick={() => void copy(config)} />
                  </HStack>
                </>
              )}
            </VStack>
            <Divider />
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <Heading level={3}>Codex Skill</Heading>
                {status.skillInstalled ? <Text type="supporting">{t($ => $.settings.skillPresent)}</Text>
                  : <Button label={t($ => $.settings.skillInstall)} variant="secondary" size="sm"
                      isLoading={installing} isDisabled={status.skillConflict || !status.installed}
                      onClick={() => void install()} />}
              </HStack>
              <Text type="code" wordBreak="break-all">{status.skillDir}</Text>
              <Text color="secondary" type="supporting">
                {status.skillConflict ? t($ => $.settings.skillConflict) : t($ => $.settings.skillHint)}
              </Text>
            </VStack>
          </>
        )}
    </VStack>
  );
}
