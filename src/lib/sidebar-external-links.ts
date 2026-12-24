import type { NavSection } from '../types/navigation';
import type { SidebarOrdering } from './sidebar-ordering';

type SnapshotEntry = { slug: string | null; url: string; title: string };

export type SidebarSnapshot = {
  baseUrl: string;
  sections: { title: string; pages: SnapshotEntry[] }[];
};

/**
 * 英語サイトのサイドバーにある外部リンクを、日本語のサイドバーの同じ位置に加える。
 *
 * 直前のページに翻訳がなければ、翻訳のある手前のページの後に置く。
 * 対応する日本語のカテゴリがなければ、リンクが黙って消えないよう例外にする。
 */
export function addExternalLinks(
  sections: NavSection[],
  snapshot: SidebarSnapshot,
  ordering: SidebarOrdering
): NavSection[] {
  // MadCap はリンクのない見出しも slug なしで出力する。その URL は baseUrl の下になる。
  const isExternalLink = ({ slug, url }: SnapshotEntry) =>
    slug === null && /^https?:\/\//.test(url) && !url.startsWith(`${snapshot.baseUrl}/`);
  const categoryIndex = (label: string) => ordering.categoryIndexByLabel.get(label) ?? Infinity;

  const result = sections.map(({ label, items }) => ({ label, items: [...items] }));

  for (const { title, pages } of snapshot.sections) {
    if (!pages.some(isExternalLink)) continue;

    const label = ordering.categoryLabelBySection.get(title);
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
