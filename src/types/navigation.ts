export type NavPage = {
  kind: 'page';
  title: string;
  slug: string;
  description: string;
};

export type NavExternalLink = {
  kind: 'external';
  title: string;
  href: string;
};

export type NavItem = NavPage | NavExternalLink;

export type NavSection = {
  label: string;
  items: NavItem[];
};
