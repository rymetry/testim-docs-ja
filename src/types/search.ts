export type SearchDocument = {
  id: string;
  type: 'page' | 'heading';
  title: string;
  slug: string;
  description: string;
  category: string;
  keywords: string[];
  parentTitle: string;
  headingSlug: string;
};

export type IndexedSearchDocument = Omit<SearchDocument, 'keywords'> & {
  keywords: string;
};

export type SearchResult = SearchDocument & {
  /** 一致した単語と文字列。小文字で、空白と記号の有無は元の文字列と違うことがある。 */
  terms: string[];
};

export type SearchEngine = {
  /** 関連度の高い順に、一致したすべての項目を返す。 */
  search: (query: string, category: string | null) => SearchResult[];
};

export type ResultGroup = {
  slug: string;
  page?: SearchResult;
  headings: SearchResult[];
};

export type SearchIndexStatus = 'idle' | 'loading' | 'ready' | 'error';

export type SearchIndexState = {
  searchEngine: SearchEngine | null;
  categories: string[];
  indexStatus: SearchIndexStatus;
};
