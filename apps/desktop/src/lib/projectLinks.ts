import { repository } from '../../../../package.json';

const root = repository.url.replace(/\.git$/, '');

export const projectLinks = {
  repository: root,
  guide: root + '/blob/main/docs/guide.zh-CN.md',
  releases: root + '/releases',
  feedback: root + '/issues/new/choose',
  license: root + '/blob/main/LICENSE',
};

export function releaseUrl(tag: string) {
  return projectLinks.releases + '/tag/v' + encodeURIComponent(tag);
}
