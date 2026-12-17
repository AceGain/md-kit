import { Component, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { preview, source } from './editorLoader';

function EditorStatus({ retry }: { retry?: () => void }) {
  const { t } = useTranslation();
  return (
    <Center height="100%">
      <VStack gap={2} style={{ alignItems: 'center' }}>
        <Text type="supporting" color="secondary" role={retry ? 'alert' : 'status'}>
          {retry ? t($ => $.editor.loadFailed) : t($ => $.editor.loadingEditor)}
        </Text>
        {retry && <Button label={t($ => $.editor.retry)} size="sm" variant="secondary" onClick={retry} />}
      </VStack>
    </Center>
  );
}

// Each pane can load or recover independently, including in split mode.
class EditorPane extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <EditorStatus retry={() => this.setState({ failed: false })} />;
    }
    return this.props.children;
  }
}

export function SourceEditor(props: ComponentProps<typeof import('../components/SourceEditor').SourceEditor>) {
  const Editor = source.useEditor();
  if (!Editor || Editor === 'failed') return <EditorStatus retry={Editor ? source.retry : undefined} />;
  return <EditorPane><Editor {...props} /></EditorPane>;
}

export function MilkdownEditor(props: ComponentProps<typeof import('../components/MilkdownEditor').MilkdownEditor>) {
  const Editor = preview.useEditor();
  if (!Editor || Editor === 'failed') return <EditorStatus retry={Editor ? preview.retry : undefined} />;
  return <EditorPane><Editor {...props} /></EditorPane>;
}
