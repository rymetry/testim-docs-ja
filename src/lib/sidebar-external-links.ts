import type { NavSection } from '../types/navigation';
import type { SidebarOrdering } from './sidebar-ordering';

type SnapshotEntry = { slug: string | null; url: string; title: string };

export type SidebarSnapshot = {
  baseUrl: string;
  sections: { title: string; pages: SnapshotEntry[] }[];
};

export function addExternalLinks(
  sections: NavSection[],
  snapshot: SidebarSnapshot,
  ordering: SidebarOrdering
): NavSection[] {
  const isExternalLink = ({ slug, url }: SnapshotEntry) =>
    slug === null &&
    /^https?:\/\//.test(url) &&
    !`${url.split(/[?#]/)[0]}/`.startsWith(`${snapshot.baseUrl}/`);
  const categoryIndex = (label: string) => ordering.categoryIndexByLabel.get(label) ?? Infinity;

  const result = sections.map(({ label, items }) => ({ label, items: [...items] }));

  for (const { title, pages } of snapshot.sections) {
    if (!pages.some(isExternalLink)) continue;

    const label = ordering.categoryLabelByEnglishSection.get(title);
    if (label === undefined) {
      throw new Error(
        `[docs] addExternalLinks: "${title}" has an external link in snapshots/en/sidebar.json but no category in SIDEBAR_URLS.md`
      );
    }

    let section = result.find((candidate) => candidate.label === label);
    if (!section) {
      section = { label, items: [] };
      const next = result.findIndex((other) => categoryIndex(other.label) > categoryIndex(label));
      result.splice(next === -1 ? result.length : next, 0, section);
    }

    const { items } = section;
    let position = 0;
    for (const entry of pages) {
      if (isExternalLink(entry)) {
        items.splice(position, 0, { kind: 'external', title: entry.title, href: entry.url });
        position += 1;
        continue;
      }
      const index = items.findIndex((item) => item.kind === 'page' && item.slug === entry.slug);
      if (index !== -1) position = index + 1;
    }
  }

  return result;
}
