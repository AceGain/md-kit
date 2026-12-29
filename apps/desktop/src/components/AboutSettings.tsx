import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { Link, LinkProvider } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import {
  ArrowUpRightIcon, BookOpenIcon, ChatBubbleLeftRightIcon, ChevronRightIcon,
  ClockIcon, CodeBracketIcon, ScaleIcon, ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { author, license, version } from '../../../../package.json';
import { projectLinks } from '../lib/projectLinks';
import { openExternalLink } from '../lib/tauri';
import { UpdateSettings } from './UpdateSettings';

// Keep real anchors for keyboard navigation and route project links out of the WebView.
function ProjectLink({ href, onClick, ...props }: ComponentProps<'a'>) {
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <a {...props} href={href} target="_blank" rel="noopener noreferrer" onClick={event => {
      onClick?.(event);
      if (!href || event.defaultPrevented) return;
      event.preventDefault();
      void openExternalLink(href).catch(() => {
        toast({ body: t($ => $.about.linkError), type: 'error', uniqueID: 'about-link' });
      });
    }} />
  );
}

function ResourceRow({ icon, label, hint, ...action }: {
  icon: typeof BookOpenIcon;
  label: string;
  hint: string;
} & ({ href: string } | { onClick: () => void })) {
  return (
    <ListItem
      startContent={<Icon icon={icon} color="secondary" />}
      label={<Text weight="semibold">{label}</Text>}
      description={<Text type="supporting" color="secondary">{hint}</Text>}
      endContent={<Icon icon={'href' in action ? ArrowUpRightIcon : ChevronRightIcon} size="sm" color="secondary" />}
      {...action}
    />
  );
}

export function AboutSettings() {
  const { t } = useTranslation();
  const [detail, setDetail] = useState<'privacy' | 'license' | null>(null);
  return (
    <LinkProvider component={ProjectLink}>
      <VStack gap={5}>
        <Heading level={2}>{t($ => $.settings.about)}</Heading>
        <HStack gap={4} vAlign="center">
          <Avatar src="/icon.svg" alt="MD Kit" size={64} shape="rounded" tooltip={false} />
          <VStack gap={1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text weight="bold" size="xl">MD Kit</Text>
              <Text type="supporting" color="secondary">{t($ => $.updates.version)} {version}</Text>
            </HStack>
            <Text color="secondary">{t($ => $.about.description)}</Text>
          </VStack>
        </HStack>
        <VStack gap={0}>
          <UpdateSettings />
          <Divider />
          <List edge="outset">
            <ResourceRow icon={ClockIcon} label={t($ => $.about.releases)} hint={t($ => $.about.releasesHint)}
              href={projectLinks.releases} />
          </List>
        </VStack>
        <List header={<Heading level={3}>{t($ => $.about.help)}</Heading>} edge="outset" hasDividers>
          <ResourceRow icon={BookOpenIcon} label={t($ => $.about.guide)} hint={t($ => $.about.guideHint)}
            href={projectLinks.guide} />
          <ResourceRow icon={ChatBubbleLeftRightIcon} label={t($ => $.about.feedback)} hint={t($ => $.about.feedbackHint)}
            href={projectLinks.feedback} />
        </List>
        <List header={<Heading level={3}>{t($ => $.about.project)}</Heading>} edge="outset" hasDividers>
          <ResourceRow icon={CodeBracketIcon} label={t($ => $.about.repository)} hint={t($ => $.about.repositoryHint)}
            href={projectLinks.repository} />
          <ResourceRow icon={ShieldCheckIcon} label={t($ => $.about.privacy)} hint={t($ => $.about.privacyHint)}
            onClick={() => setDetail('privacy')} />
          <ResourceRow icon={ScaleIcon} label={t($ => $.about.license)} hint={t($ => $.about.licenseHint)}
            onClick={() => setDetail('license')} />
        </List>
        <VStack gap={3}>
          <Divider />
          <HStack hAlign="between" wrap="wrap" gap={2}>
            <Text type="supporting" color="secondary">{t($ => $.about.maintainer, { author })}</Text>
            <Text type="supporting" color="secondary">{license}</Text>
          </HStack>
        </VStack>
      </VStack>
      {detail && (
        <Dialog isOpen onOpenChange={open => { if (!open) setDetail(null); }}>
          <DialogHeader title={detail === 'privacy' ? t($ => $.about.privacy) : t($ => $.about.license)} />
          <VStack padding={4} gap={4}>
            {detail === 'privacy' ? (
              <>
                <VStack gap={1}>
                  <Heading level={3}>{t($ => $.about.local)}</Heading>
                  <Text>{t($ => $.about.localInfo)}</Text>
                </VStack>
                <VStack gap={1}>
                  <Heading level={3}>{t($ => $.about.network)}</Heading>
                  <Text>{t($ => $.about.networkInfo)}</Text>
                </VStack>
                <VStack gap={1}>
                  <Heading level={3}>{t($ => $.settings.ai)}</Heading>
                  <Text>{t($ => $.about.aiInfo)}</Text>
                </VStack>
              </>
            ) : (
              <>
                <Text>{t($ => $.about.licenseInfo, { license })}</Text>
                <Text>{t($ => $.about.thanks)}</Text>
                <Link href={projectLinks.license} hasUnderline>{t($ => $.about.licenseLink)}</Link>
              </>
            )}
            <HStack hAlign="end">
              <Button label={t($ => $.dialogs.close)} variant="secondary" onClick={() => setDetail(null)} />
            </HStack>
          </VStack>
        </Dialog>
      )}
    </LinkProvider>
  );
}
