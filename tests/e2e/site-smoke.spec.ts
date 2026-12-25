import { readFile } from 'node:fs/promises';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import astroConfig from '../../astro.config.mjs';
import { SITE } from '../../src/lib/site';

type RuntimeIssue = { message: string; url?: string };

const runtimeIssues = new WeakMap<Page, RuntimeIssue[]>();
const checkedResourceTypes = new Set(['script', 'stylesheet', 'font', 'image']);
const isRemoteTarget = Boolean(process.env.PLAYWRIGHT_BASE_URL);
const expectedDocument404ConsoleErrorPattern =
  /^console\.error: Failed to load resource: the server responded with a status of 404 \((?:Not Found)?\)$/;
const visualViewports = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'mobile-390x844', width: 390, height: 844 },
];
const subpixelTolerance = 1;

async function expectHeadingJustBelowHeader(page: Page, headingId: string) {
  await expect(async () => {
    const header = await page.getByRole('banner').boundingBox();
    const heading = await page.locator(`[id="${headingId}"]`).boundingBox();
    expect(Math.abs(header!.y), 'ヘッダーの画面上端からのずれ').toBeLessThanOrEqual(
      subpixelTolerance
    );

    const headerBottom = header!.y + header!.height;
    const gap = heading!.y - headerBottom;
    expect(gap, 'ヘッダーの下端から見出しの上端までの距離').toBeGreaterThanOrEqual(
      -subpixelTolerance
    );
    expect(gap, 'ヘッダーの下端から見出しの上端までの距離').toBeLessThanOrEqual(80);

    expect(heading!.y + heading!.height, '見出しの下端').toBeLessThanOrEqual(
      page.viewportSize()!.height + subpixelTolerance
    );
  }).toPass({ timeout: 5_000 });
}

const headingJumpPath = '/docs/advanced-editing/validations/add-network-validation';
const headingIds = {
  h2: 'リクエストボディとレスポンスボディのキャプチャ',
  h3: 'ネットワーク検証の例',
  h4: '単一のリクエストを検証する',
};

async function followInPageLink(page: Page) {
  await page.locator('.callout').getByRole('link', { name: headingIds.h2 }).press('Enter');
  await expectHeadingJustBelowHeader(page, headingIds.h2);
}

async function expectJumpsToLandJustBelowHeader(page: Page) {
  for (const headingId of [headingIds.h3, headingIds.h4]) {
    await page.goto(`${headingJumpPath}#${headingId}`);
    await expectHeadingJustBelowHeader(page, headingId);
  }

  await page.goto(headingJumpPath);
  await followInPageLink(page);
}

async function setTextSize(page: Page, percent: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: (16 * percent) / 100 } });
}

type Redirect = { status: number; location: string };

// 設定からの欠落や転送先の誤りに気づけるよう、期待値を設定から作らずにここへ書く。
const expectedRedirects = {
  // Markdown の配置から自動で作られる転送の代表
  '/docs/api-access': '/docs/administration/api-access',
  // astro.config.mjs に手で書いた転送
  '/docs/ai-data-usage-policy': '/docs/overview/testim-overview/use-ai-in-with-testim',
  '/docs/applitools-integration': '/docs/integrations/visual-validation',
  '/docs/browserstack-integration-1': '/docs/integrations/grid-management/browserstack-integration',
  '/docs/browserstack-integration-copy':
    '/docs/integrations/grid-management/lambdatest-integration',
  '/docs/changelog': '/docs/overview/changelog',
  '/docs/integrations/grid-management/browserstack-integration-1':
    '/docs/integrations/grid-management/browserstack-integration',
  '/docs/integrations/grid-management/browserstack-integration-copy':
    '/docs/integrations/grid-management/lambdatest-integration',
  '/docs/overview/testim-overview/use-ai-in-with-testim/ai-data-usage-policy':
    '/docs/overview/testim-overview/use-ai-in-with-testim',
};

/** 転送は Vercel が処理し `astro preview` は行わないため、手元ではビルドが出力した規則に当てる。 */
async function createRedirectResolver(request: APIRequestContext) {
  if (isRemoteTarget) {
    return async (path: string): Promise<Redirect | undefined> => {
      const response = await request.get(path, { maxRedirects: 0 });
      const { location } = response.headers();
      const { origin } = new URL(response.url());
      return location
        ? {
            status: response.status(),
            location: new URL(location, response.url()).href.replace(origin, ''),
          }
        : undefined;
    };
  }

  const { routes } = JSON.parse(await readFile('.vercel/output/config.json', 'utf8')) as {
    routes: Array<{
      handle?: string;
      src?: string;
      status?: number;
      headers?: Record<string, string>;
    }>;
  };
  // Vercel は規則を上から順に当てる。filesystem より後では、404 の規則が転送より先に一致しうる。
  const rules = routes.slice(
    0,
    routes.findIndex(({ handle }) => handle === 'filesystem')
  );
  return async (path: string): Promise<Redirect | undefined> => {
    const rule = rules.find(({ src }) => src && new RegExp(src).test(path));
    return rule?.status && rule.headers?.Location
      ? { status: rule.status, location: rule.headers.Location }
      : undefined;
  };
}

type SnapshotEntry = { slug: string | null; url: string; title: string };

const externalUrlPattern = /^(?!https:\/\/docs\.tricentis\.com\/testim(?:[/?#]|$))https?:\/\//;

async function readExternalLinkBetweenPages() {
  const { sections } = JSON.parse(await readFile('snapshots/en/sidebar.json', 'utf8')) as {
    sections: { pages: SnapshotEntry[] }[];
  };

  for (const { pages } of sections) {
    for (const [index, { slug, url, title }] of pages.entries()) {
      const previous = pages[index - 1]?.slug;
      const next = pages[index + 1]?.slug;
      if (slug === null && externalUrlPattern.test(url) && previous && next) {
        return { title, url, previousPage: `/docs/${previous}`, nextPage: `/docs/${next}` };
      }
    }
  }
  throw new Error('snapshots/en/sidebar.json に、2 つのページに挟まれた外部リンクがありません');
}

async function stubExternalSite(page: Page, url: string) {
  await page
    .context()
    .route(`${new URL(url).origin}/**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>stub</title>' })
    );
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

/** WCAG AA の下限。`large` は 24px 以上か、太字で 18.66px 以上の文字。 */
const minimumContrast = { text: 4.5, large: 3, icon: 3 };

/** WCAG 2 のコントラスト比を確かめる。背景は、祖先から要素自身までの塗りつぶしを重ねた色。 */
async function expectReadable(
  locator: Locator,
  kind: keyof typeof minimumContrast,
  pseudoElement?: string
) {
  const contrast = await locator.evaluate(async (element, pseudo) => {
    const transitions = document
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map((transition) => transition.finished));

    const context = document.createElement('canvas').getContext('2d', {
      willReadFrequently: true,
    })!;
    const luminance = (layers: string[]) => {
      for (const color of layers) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      const { data } = context.getImageData(0, 0, 1, 1);
      const [red, green, blue] = Array.from(data.slice(0, 3), (channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };

    const background: string[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      background.unshift(getComputedStyle(node).backgroundColor);
    }
    background.unshift('white');
    const [darker, lighter] = [
      luminance(background),
      luminance([...background, getComputedStyle(element, pseudo).color]),
    ].sort((a, b) => a - b);
    return (lighter + 0.05) / (darker + 0.05);
  }, pseudoElement);
  expect(contrast, `${locator} のコントラスト比`).toBeGreaterThanOrEqual(minimumContrast[kind]);
}

/** 読み込みが終わる前のクリックは効かないので、検索ダイアログが開くまで繰り返す。 */
async function openSearch(page: Page) {
  const searchInput = page.getByRole('combobox', { name: '検索クエリ' });
  await expect(async () => {
    if (!(await searchInput.isVisible())) {
      await page.getByRole('button', { name: '検索', exact: true }).click({ timeout: 1_000 });
    }
    await expect(searchInput).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return searchInput;
}

function acknowledgeExpectedDocument404(page: Page) {
  const issues = runtimeIssues.get(page) ?? [];
  const matchingIndexes = issues.flatMap((issue, index) =>
    expectedDocument404ConsoleErrorPattern.test(issue.message) && issue.url === page.url()
      ? [index]
      : []
  );
  expect(
    matchingIndexes.length,
    '404ドキュメントに付随する既知のconsole error数'
  ).toBeLessThanOrEqual(1);

  if (matchingIndexes.length === 1) {
    issues.splice(matchingIndexes[0], 1);
  }
}

test.beforeEach(async ({ page }) => {
  const issues: RuntimeIssue[] = [];
  runtimeIssues.set(page, issues);

  page.on('pageerror', (error) => {
    issues.push({ message: `pageerror: ${error.message}` });
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      issues.push({
        message: `console.error: ${message.text()}`,
        url: message.location().url,
      });
    }
  });
  page.on('requestfailed', (request) => {
    if (checkedResourceTypes.has(request.resourceType())) {
      issues.push({
        message: `requestfailed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`,
      });
    }
  });
  page.on('response', (response) => {
    if (checkedResourceTypes.has(response.request().resourceType()) && response.status() >= 400) {
      issues.push({ message: `response: ${response.status()} ${response.url()}` });
    }
  });
});

test.afterEach(async ({ page }) => {
  expect(runtimeIssues.get(page) ?? [], 'ブラウザー実行時のエラー').toEqual([]);
});

test('トップページから代表ドキュメントへ遷移できる', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(SITE.title);
  for (const name of ['og:title', 'twitter:title']) {
    await expect(page.locator(`meta[property="${name}"], meta[name="${name}"]`)).toHaveAttribute(
      'content',
      SITE.title
    );
  }
  await expect(
    page.getByRole('heading', { name: /Tricentis Testim.*ユーザー制作日本語翻訳ドキュメント/ })
  ).toBeVisible();
  // フォントの読み込み中に移動すると、取り消された読み込みがエラーに数えられる。
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('link', { name: 'ドキュメントを読む' }).click();
  await expect(page).toHaveURL(/\/docs\/overview\/testim-overview\/?$/);
  await expect(page).toHaveTitle(`Testim 概要 | ${SITE.title}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('トップページのカードは 3 枚で、Documentation が 2 列分の幅に広がる', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/');

  await expect(page.locator('main h2')).toHaveText([
    'Documentation',
    'Tricentis Service Status',
    'GitHub Repository',
  ]);
  const [documentation, status, repository] = await page
    .locator('main a:has(h2)')
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().toJSON()));
  expect(status.top).toBe(repository.top);
  expect(documentation.left).toBe(status.left);
  expect(documentation.right).toBe(repository.right);
});

test('トップページのボタンとアイコンが背景と見分けられる', async ({ page }) => {
  await page.goto('/');

  const button = page.getByRole('link', { name: 'ドキュメントを読む' });
  const buttonBackground = () =>
    button.evaluate((element) => getComputedStyle(element).backgroundColor);
  const restingBackground = await buttonBackground();
  await button.hover();
  await expect.poll(buttonBackground).not.toBe(restingBackground);
  await expectReadable(button, 'text');

  const externalLinkIcons = page.locator('main h2 + svg');
  await expect(externalLinkIcons).toHaveCount(2);
  const footerIcons = page.locator('footer a[aria-label]');
  await expect(footerIcons).toHaveCount(3);
  for (const icon of [...(await externalLinkIcons.all()), ...(await footerIcons.all())]) {
    await expectReadable(icon, 'icon');
  }
});

test('ドキュメントページの目次の見出しとカテゴリ選択の矢印が背景と見分けられる', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/docs/administration/api-access');
  await expectReadable(page.getByRole('heading', { name: '目次' }), 'text');

  await page.setViewportSize({ width: 390, height: 844 });
  await expectReadable(page.locator('select + svg'), 'icon');
});

test('検索ダイアログの文字が背景と見分けられる', async ({ page }) => {
  await page.goto('/docs/overview/testim-overview');

  const searchInput = await openSearch(page);
  await expectReadable(searchInput, 'text', '::placeholder');
  await expectReadable(page.locator('svg:has(+ [role="combobox"])'), 'icon');
  await expectReadable(page.getByRole('button', { name: 'すべて', pressed: true }), 'text');

  await searchInput.fill('設定');
  await expectReadable(page.getByText(/件の結果$|件を表示$/), 'text');
  const headingResult = page.getByRole('option').filter({ hasText: '#' }).first();
  await headingResult.hover();
  await expect(headingResult).toHaveAttribute('aria-selected', 'true');
  await expectReadable(headingResult.locator('span').first(), 'text');
  await expectReadable(headingResult.getByText('#', { exact: true }), 'text');

  const category = page
    .getByRole('group', { name: 'カテゴリフィルター' })
    .getByRole('button')
    .nth(1);
  await category.click();
  await expect(category).toHaveAttribute('aria-pressed', 'true');
  await expectReadable(category, 'text');
});

test('デスクトップのサイドバーからドキュメントへ遷移できる', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/docs/overview/testim-overview');

  const navigation = page.getByRole('navigation', { name: 'ドキュメントナビゲーション' });
  await expect(navigation).toBeVisible();
  await navigation.getByRole('link', { name: 'Web とモバイルテスト', exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/overview\/testim-overview\/testim-automate\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Web とモバイルテスト' })).toBeVisible();
});

test('デスクトップのサイドバーの外部リンクが英語サイトと同じ位置にあり、新しいタブで開く', async ({
  page,
}) => {
  const externalLink = await readExternalLinkBetweenPages();
  await stubExternalSite(page, externalLink.url);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/docs/overview/testim-overview');

  const navigation = page.getByRole('navigation', { name: 'ドキュメントナビゲーション' });
  const destinations = await navigation
    .getByRole('link')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  const index = destinations.indexOf(externalLink.previousPage);
  expect(destinations.slice(index, index + 3)).toEqual([
    externalLink.previousPage,
    externalLink.url,
    externalLink.nextPage,
  ]);

  const link = navigation.getByRole('link').nth(index + 1);
  await expect(link).toHaveAccessibleName(`${externalLink.title} （外部サイト）`);
  await expect(link.locator('svg')).toBeVisible();

  const opened = page.waitForEvent('popup');
  await link.click();
  await expect(await opened).toHaveURL(externalLink.url);
  await expect(page).toHaveURL(/\/docs\/overview\/testim-overview\/?$/);
});

test('APIドキュメントのMarkdown拡張と主要画像が本番ビルドで描画される', async ({ page }) => {
  await page.goto('/docs/administration/api-access');

  await expect(page.getByRole('heading', { level: 1, name: 'Testim REST API' })).toBeVisible();
  await expect(page.locator('.callout').first()).toBeVisible();
  await expect(page.locator('.expressive-code').first()).toBeVisible();
  await expect(page.locator('.heading-link').first()).toBeVisible();

  const contentImage = page.getByRole('img', {
    name: 'API 設定ページと Generate API Key ボタン',
  });
  await expect(contentImage).toBeVisible();
  await expect(contentImage).toHaveJSProperty('complete', true);
  expect(
    await contentImage.evaluate((image: HTMLImageElement) => image.naturalWidth)
  ).toBeGreaterThan(0);
});

test('記録ドキュメントの表と主要画像が本番ビルドで描画される', async ({ page }) => {
  await page.goto('/docs/recording-tests/how-to-record-a-test');

  await expect(page.getByRole('heading', { level: 1, name: 'Web テストの記録方法' })).toBeVisible();
  await expect(page.locator('.overflow-x-auto > table').first()).toBeVisible();

  const contentImage = page.getByRole('img', { name: 'New Test の作成' });
  await expect(contentImage).toBeVisible();
  await expect(contentImage).toHaveJSProperty('complete', true);
  expect(
    await contentImage.evaluate((image: HTMLImageElement) => image.naturalWidth)
  ).toBeGreaterThan(0);
});

test('見出しの明示的な ID 指定が id になり本文に表示されない', async ({ page }) => {
  await page.goto('/docs/advanced-editing/api-testing#using-parameters');

  const heading = page.locator('h2#using-parameters');
  await expect(heading).toHaveText('パラメーターの使用');
  await expect(heading).toBeInViewport();
  await expect(page.locator('main')).not.toContainText('{#');
});

for (const width of [195, 320, 390, 640, 768, 1024, 1440]) {
  test(`幅 ${width}px で移動先の見出しが固定ヘッダーに隠れない`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await expectJumpsToLandJustBelowHeader(page);
  });
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 500, height: 370 },
]) {
  test(`文字サイズ 150%、${width}×${height} で移動先の見出しが見える`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setTextSize(page, 150);
    await expectJumpsToLandJustBelowHeader(page);
  });
}

for (const { width, height, textSize } of [
  { width: 390, height: 320, textSize: 100 },
  { width: 195, height: 500, textSize: 100 },
  { width: 390, height: 1000, textSize: 200 },
]) {
  test(`文字サイズ ${textSize}%、${width}×${height} で長い見出しの全体が見える`, async ({
    page,
  }) => {
    const headingId =
      'testim-for-salesforce-はウェブサイトや他のアプリケーション全体でのエンドツーエンドテストを可能にしますか';
    await page.setViewportSize({ width, height });
    if (textSize !== 100) {
      await setTextSize(page, textSize);
    }
    await page.goto(`/docs/salesforce-testing/faq#${headingId}`);
    await expectHeadingJustBelowHeader(page, headingId);
  });
}

test('画面を回転した後も移動先の見出しが固定ヘッダーに隠れない', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(headingJumpPath);
  await page.setViewportSize({ width: 390, height: 844 });
  await followInPageLink(page);
});

test('検索中に画面を回転しても、選んだ見出しが固定ヘッダーに隠れない', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/docs/advanced-editing/api-testing');

  const input = await openSearch(page);
  await page.setViewportSize({ width: 390, height: 844 });

  const option = page.getByRole('option', { name: /^API テスト.*パラメーターの使用$/ });
  await expect(async () => {
    await input.fill('パラメーターの使用');
    await expect(option).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await option.click();
  await expect(page).toHaveURL(/#using-parameters$/);
  await page.keyboard.press('Escape');
  await expectHeadingJustBelowHeader(page, 'using-parameters');
});

test('非表示のタブで読み込み中にヘッダーが高くなっても、見出しが隠れない', async ({ page }) => {
  // 非表示のタブは描画されず、ResizeObserver が通知しない。
  // スクロールバーの表示などで本文が狭まると、サイト名の行が増えてヘッダーが高くなる。
  await page.addInitScript(() => {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    document.addEventListener(
      'readystatechange',
      () => {
        document.documentElement.style.paddingRight = '40px';
      },
      { once: true }
    );
  });
  await page.setViewportSize({ width: 230, height: 844 });
  await expectJumpsToLandJustBelowHeader(page);
});

test.describe('JavaScript が無効', () => {
  test.use({ javaScriptEnabled: false });

  for (const { width, height } of [
    { width: 160, height: 844 },
    { width: 500, height: 280 },
  ]) {
    test(`${width}×${height} で移動先の見出しをヘッダーが覆わない`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const headingId of Object.values(headingIds)) {
        await page.goto(`${headingJumpPath}#${headingId}`);
        await expect(page.locator(`[id="${headingId}"]`)).toBeInViewport({ ratio: 0.99 });
        await expect(page.getByRole('banner')).not.toBeInViewport();
      }
    });
  }
});

test('検索インデックスとキーボード操作が機能する', async ({ page }) => {
  await page.goto('/docs/overview/testim-overview');

  const searchResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/search.json') && response.request().method() === 'GET'
  );
  await openSearch(page);
  const response = await searchResponse;
  expect(response.status()).toBe(200);
  await expect(page.getByRole('dialog', { name: 'ドキュメント検索' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'ドキュメント検索' })).toBeHidden();

  const searchInput = await openSearch(page);
  await searchInput.fill('REST API');
  await expect(
    page.getByRole('option').filter({ hasText: 'Testim REST API' }).first()
  ).toBeVisible();
  await searchInput.press('ArrowDown');
  await searchInput.press('ArrowUp');
  await searchInput.press('Enter');
  await expect(page).toHaveURL(/\/docs\/administration\/api-access\/?$/);
});

for (const { browser, removeSegmenter } of [
  { browser: '標準のブラウザ', removeSegmenter: false },
  { browser: 'Intl.Segmenter がないブラウザ', removeSegmenter: true },
]) {
  test(`見出しの途中にある日本語の単語で検索できる（${browser}）`, async ({ page }) => {
    if (removeSegmenter) {
      await page.addInitScript(() => Reflect.deleteProperty(Intl, 'Segmenter'));
    }
    await page.goto('/docs/overview/testim-overview');
    expect(await page.evaluate(() => 'Segmenter' in Intl)).toBe(!removeSegmenter);

    const searchInput = await openSearch(page);
    for (const { word, title } of [
      { word: '使い方', title: 'Testim の使い方を学ぶ' },
      { word: '最適化', title: 'Fasten Your Seatbelts! Web テスト記録プロセスの最適化' },
    ]) {
      await searchInput.fill(word);
      const result = page.getByRole('option').filter({ hasText: title });
      await expect(result).toBeVisible();
      await expect(result.locator('mark')).toHaveText([word]);
    }
  });
}

test('見出しを検索すると、ページの下に並んだその見出しが選ばれ、Enter で移動する', async ({
  page,
}) => {
  await page.goto('/docs/overview/testim-overview');

  const searchInput = await openSearch(page);
  await searchInput.fill('設定');
  await searchInput.press('ArrowUp');
  await expect(page.getByRole('option').last()).toHaveAttribute('aria-selected', 'true');

  await searchInput.fill('テストを記録する');
  const selected = page.getByRole('option', { selected: true });
  await expect(selected).toHaveText(/#テストを記録する$/);
  const pageOption = page.getByRole('option').first();
  await expect(pageOption).toHaveAttribute('aria-selected', 'false');
  await expect(pageOption).toBeInViewport({ ratio: 1 });

  await searchInput.press('Enter');
  await expect(page).toHaveURL(/#/);
  await expect(
    page.getByRole('heading', { name: 'テストを記録する', exact: true })
  ).toBeInViewport();
});

test('開いているページの見出しを検索して Enter を押すと、ダイアログが閉じて見出しが見える', async ({
  page,
}) => {
  await page.goto('/docs/overview/testim-overview/enhanced-mode-mobile');
  const dialog = page.getByRole('dialog', { name: 'ドキュメント検索' });
  await page.getByRole('main').getByRole('link').first().focus();
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();

  const searchInput = dialog.getByRole('combobox', { name: '検索クエリ' });
  await searchInput.fill('Enhanced mode の利点');
  await expect(dialog.getByRole('option', { selected: true })).toHaveText(/#Enhanced mode の利点$/);
  await searchInput.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/enhanced-mode-mobile\/?#/);
  await expect(page.getByRole('heading', { name: 'Enhanced mode の利点' })).toBeInViewport();
});

test('ほかのページの結果を開くときは、「戻る」で検索結果に戻れるように、ダイアログを閉じない', async ({
  page,
}) => {
  await page.goto('/docs/overview/testim-overview');
  // 204 を返すと、ブラウザは今のページに残る。
  await page.route('**/docs/administration/api-access', (route) => route.fulfill({ status: 204 }));

  const searchInput = await openSearch(page);
  await searchInput.fill('REST API');
  const request = page.waitForRequest('**/docs/administration/api-access');
  await page.getByRole('option').filter({ hasText: 'Testim REST API' }).first().click();
  await request;

  await expect(searchInput).toHaveValue('REST API');
  await expect(page.getByRole('option', { selected: true })).toBeVisible();
});

test('止まったマウスの下の行は、入力や矢印キーでは選ばれず、マウスを動かすかホイールを回すと選ばれる', async ({
  page,
}) => {
  await page.goto('/docs/overview/testim-overview');
  await page.mouse.move(640, 400);
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 1_000 });
  }).toPass();

  const searchInput = page.getByRole('combobox', { name: '検索クエリ' });
  const selected = page.getByRole('option', { selected: true });
  const optionUnderMouse = page.locator('[role=option]:hover');
  for (const useMouse of [
    () => page.mouse.wheel(0, 100),
    () => page.mouse.move(642, 400),
    () => page.mouse.move(642, 402),
  ]) {
    // 空にすると Delete キーも送るので、別の語を入れて、入力だけで結果を変える。
    await searchInput.fill('テスト');
    await searchInput.fill('編集したテストを保存する');
    await expect(selected).toHaveText(/#編集したテストを保存する$/);
    // 止まったマウスの下で行が動いただけでも mousemove を送るブラウザの動作。
    await optionUnderMouse.dispatchEvent('mousemove', { movementX: 0, movementY: 0 });
    await expect(optionUnderMouse).toHaveAttribute('aria-selected', 'false');

    await useMouse();
    await expect(optionUnderMouse).toHaveAttribute('aria-selected', 'true');
  }

  const count = await page.getByRole('option').count();
  const start = Number((await selected.getAttribute('id'))?.replace('search-result-', ''));
  for (let step = 1; step < count; step += 1) {
    await page.keyboard.press('ArrowDown');
    await expect(selected).toHaveId(`search-result-${(start + step) % count}`);
  }
});

test('先頭の結果にマウスを置いたまま、検索結果をスクロールできる', async ({ page }) => {
  await page.goto('/docs/overview/testim-overview');

  const searchInput = await openSearch(page);
  await searchInput.fill('テストを保存する');
  await page
    .getByRole('option')
    .first()
    .hover({ position: { x: 100, y: 20 } });

  const list = page.locator('div:has(> #search-listbox)');
  const firstOption = page.getByRole('option').first();
  await page.mouse.wheel(0, 100);
  await expect(firstOption).toHaveAttribute('aria-selected', 'false');
  await page.mouse.wheel(0, 100);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(200);
});

test('カテゴリを選ぶと、そのカテゴリの検索結果だけを表示する', async ({ page }) => {
  await page.goto('/docs/overview/testim-overview');

  const searchInput = await openSearch(page);
  await searchInput.fill('REST API');
  const options = page.getByRole('option');
  await expect(options.filter({ hasText: /^統合/ }).first()).toBeVisible();

  await page.getByRole('button', { name: '管理者機能', exact: true }).click();
  await expect(options.filter({ hasText: /^統合/ })).toHaveCount(0);
  await expect(options.filter({ hasText: /^管理者機能Testim REST API/ })).toBeVisible();
});

test('モバイルのカテゴリナビゲーションからドキュメントへ遷移できる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/overview/testim-overview');

  await expect(page.getByRole('navigation', { name: 'ドキュメントナビゲーション' })).toBeHidden();
  const navigation = page.getByRole('combobox', { name: 'カテゴリナビゲーション' });
  await expect(navigation).toBeVisible();
  await navigation.selectOption('/docs/administration/api-access');
  await expect(page).toHaveURL(/\/docs\/administration\/api-access\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Testim REST API' })).toBeVisible();
});

test('モバイルのカテゴリナビゲーションから外部サイトを開ける', async ({ page }) => {
  const externalLink = await readExternalLinkBetweenPages();
  await stubExternalSite(page, externalLink.url);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/overview/testim-overview');

  const navigation = page.getByRole('combobox', { name: 'カテゴリナビゲーション' });
  const destinations = await navigation
    .locator('option')
    .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  const index = destinations.indexOf(externalLink.previousPage);
  expect(destinations.slice(index, index + 3)).toEqual([
    externalLink.previousPage,
    externalLink.url,
    externalLink.nextPage,
  ]);

  await navigation.selectOption({ label: `${externalLink.title}（外部サイト）` });
  await expect(page).toHaveURL(externalLink.url);
});

test('404ページが期待どおり表示される', async ({ page }) => {
  const response = await page.goto('/this-page-does-not-exist');

  expect(response?.status()).toBe(404);
  const statusCode = page.getByRole('heading', { level: 1, name: '404' });
  await expect(statusCode).toBeVisible();
  await expectReadable(statusCode, 'large');
  await expect(
    page.getByRole('heading', { level: 2, name: 'ページが見つかりません' })
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'トップページへ戻る' })).toHaveAttribute('href', '/');
  acknowledgeExpectedDocument404(page);
});

test('旧 URL が末尾スラッシュの有無にかかわらず現在のページへ転送される', async ({ request }) => {
  const destinations: Record<string, unknown> = { ...astroConfig.redirects, ...expectedRedirects };
  // 2026 年 4 月までページの URL だった短い形の全件（後継のページがない writing-features を除く）。
  // ページの改名や同名のページの追加で自動の転送が消えたら、astro.config.mjs の redirects に足す。
  const shortAddresses = await readFile('tests/e2e/fixtures/published-short-addresses.txt', 'utf8');
  const retired = isRemoteTarget
    ? Object.keys(expectedRedirects)
    : new Set([...shortAddresses.trim().split('\n'), ...Object.keys(destinations)]);

  const resolveRedirect = await createRedirectResolver(request);
  for (const address of retired) {
    const location = destinations[address];
    for (const path of [address, `${address}/`]) {
      expect(await resolveRedirect(path), path).toEqual({ status: 301, location });
    }
    const page = await request.get(String(location), { maxRedirects: 0 });
    expect(page.status(), `${address} -> ${location}`).toBe(200);
  }
});

test('現在のページが末尾スラッシュの有無にかかわらず転送されずに開く', async ({ request }) => {
  const canonical = 'https://testim-docs-ja.vercel.app/docs/overview/changelog/';
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const pages = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => url);
  expect(pages).toContain(canonical);

  if (!isRemoteTarget) {
    // Vercel は vercel.json の転送を先に適用する。転送の一覧は astro.config.mjs だけに置く。
    const vercelConfig = JSON.parse(await readFile('vercel.json', 'utf8'));
    expect(vercelConfig).not.toHaveProperty('redirects');
    expect(vercelConfig).not.toHaveProperty('trailingSlash');

    const resolveRedirect = await createRedirectResolver(request);
    for (const { pathname } of pages.map((page) => new URL(page))) {
      for (const path of [pathname, pathname.replace(/\/$/, '')]) {
        expect(await resolveRedirect(path), path).toBeUndefined();
      }
    }
  }

  for (const path of ['/docs/overview/changelog/', '/docs/overview/changelog']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toContain(`<link rel="canonical" href="${canonical}"`);
  }
});

test('robots、sitemapが有効である', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain('Sitemap:');

  const sitemap = await request.get('/sitemap-index.xml');
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain('<sitemapindex');
});

test('公開ページにセキュリティヘッダーが付与される', async ({ request }) => {
  if (isRemoteTarget) {
    const response = await request.get('/');

    expect(response.status()).toBe(200);
    expect(response.headers()).toMatchObject({
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });
  } else {
    const vercelConfig = JSON.parse(await readFile('vercel.json', 'utf8')) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    expect(vercelConfig.headers).toContainEqual(
      expect.objectContaining({
        source: '/(.*)',
        headers: expect.arrayContaining([
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ]),
      })
    );
  }
});

test('Noto Sans JPが4つのweight checkpointで日本語とLatinのglyphを読み込める', async ({ page }) => {
  // フォントはリポジトリ管理のローカル資産から配信する契約。実行時に外部フォント CDN への
  // リクエストが発生した場合は配信構成の回帰として検出する。vendoring後は、実際に
  // リポジトリ管理下のローカル資産から取得することも確認する。
  const externalFontRequests: string[] = [];
  const vendoredFontRequests: string[] = [];
  page.on('request', (request) => {
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.fontsource\.org/.test(request.url())) {
      externalFontRequests.push(request.url());
    }
    if (/\/fonts\/noto-sans-jp\/v56\/[^/?]+\.woff2(?:\?.*)?$/.test(request.url())) {
      vendoredFontRequests.push(request.url());
    }
  });

  await page.goto('/');

  // preload は latin slice のみに限定する契約。0 なら preload の消失、
  // 多数なら全 slice preload (約5MB) への回帰を意味する。期待値は 1 だが、
  // 上流の名前付き subset ブロック増加を許容するバッファとして上限は 4 にする。
  const preloadCount = await page.locator('link[rel="preload"][as="font"]').count();
  expect(preloadCount, 'フォント preload リンク数').toBeGreaterThanOrEqual(1);
  expect(preloadCount, 'フォント preload リンク数').toBeLessThanOrEqual(4);

  const fontFaceResults = await page.evaluate(async () => {
    const weights = ['400', '500', '600', '700'];
    // unicode-range 分割配信では canary 文字列を含む slice のみが取得される。
    // 文字種ごとに担当 slice が異なるため、一部の slice 消失を見逃さないよう
    // Latin・ひらがな・カタカナ・漢字を個別に検証する。
    const canaries: Record<string, string> = {
      latin: 'Testim',
      hiragana: 'てすとのきろく',
      katakana: 'テストジッコウ',
      kanji: '自動化概要',
    };
    const normalizeFamily = (family: string) => family.replace(/^(['"])(.*)\1$/, '$2');
    const fontFamily = getComputedStyle(document.documentElement)
      .getPropertyValue('--font-noto-sans-jp')
      .split(',')[0]
      .trim();
    const matchingFaces = Array.from(document.fonts).filter(
      (face) => normalizeFamily(face.family) === normalizeFamily(fontFamily)
    );
    // variable font は "400 700" のような範囲宣言になるため、単一値と範囲の両方を解釈する。
    const coversWeight = (faceWeight: string, target: number) => {
      const bounds = faceWeight
        .split(' ')
        .map((value) => Number.parseFloat(value))
        .filter((value) => !Number.isNaN(value));
      if (bounds.length === 2) {
        return target >= bounds[0] && target <= bounds[1];
      }
      if (bounds.length === 1) {
        return bounds[0] === target;
      }
      if (faceWeight === 'normal') {
        return target === 400;
      }
      return faceWeight === 'bold' && target === 700;
    };

    const isWebFontFace = (face: FontFace) =>
      normalizeFamily(face.family) === normalizeFamily(fontFamily) && face.status === 'loaded';

    const perWeight = await Promise.all(
      weights.map(async (weight) => {
        const faces = matchingFaces.filter(
          (face) => coversWeight(face.weight, Number(weight)) && face.style === 'normal'
        );
        const scripts = await Promise.all(
          Object.entries(canaries).map(async ([script, text]) => {
            // 複数文字をまとめて load すると、一部の slice が消えても他の slice が
            // マッチして非空になり欠落を見逃す。1 文字ずつ担当 slice の存在を検証する。
            const perChar = await Promise.all(
              Array.from(text).map(async (char) => {
                const faces = await document.fonts.load(`${weight} 16px ${fontFamily}`, char);
                return faces.length > 0 && faces.every(isWebFontFace);
              })
            );
            return {
              script,
              loaded: perChar.every(Boolean),
              rendered: document.fonts.check(`${weight} 16px ${fontFamily}`, text),
            };
          })
        );
        return { weight, faceCount: faces.length, scripts };
      })
    );
    return {
      perWeight,
      totalFaceCount: matchingFaces.length,
      // 全 face が範囲宣言 ("400 700") なら variable font 配信。静的インスタンス配信へ
      // 回帰すると中間 weight が faux weight に劣化するため、範囲宣言を契約とする。
      allFacesUseWeightRange: matchingFaces.every((face) => face.weight.trim().includes(' ')),
    };
  });

  for (const result of fontFaceResults.perWeight) {
    // slice 数は Google Fonts 側の分割方式に依存するため厳密値は検証しない。
    // 配信劣化の実質的な検知は文字種ごとの load・render アサーションが担う。
    expect(result.faceCount, `weight ${result.weight} のface数`).toBeGreaterThan(0);
    for (const script of result.scripts) {
      expect(script.loaded, `weight ${result.weight} の${script.script} glyph読み込み`).toBe(true);
      expect(script.rendered, `weight ${result.weight} の${script.script} glyph描画可否`).toBe(
        true
      );
    }
  }
  // variable font の範囲宣言なら slice あたり 1 rule で収まる。weight ごとの rule 複製が
  // 復活すると全ページの inline CSS が数百 KB 肥大するため、総 face 数に予算を設ける。
  expect(fontFaceResults.totalFaceCount, '@font-face 総数の予算').toBeLessThanOrEqual(200);
  expect(fontFaceResults.allFacesUseWeightRange, 'variable font 範囲宣言の維持').toBe(true);
  expect(externalFontRequests, '外部フォントCDNへの実行時リクエスト').toEqual([]);
  expect(vendoredFontRequests, 'vendoring済みフォント資産への実行時リクエスト').not.toEqual([]);
});

test('desktopとmobileでトップページが横にはみ出さない', async ({ page }, testInfo) => {
  await page.setViewportSize(visualViewports[0]);
  await page.goto('/');

  for (const viewport of visualViewports) {
    await page.setViewportSize(viewport);

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'ドキュメントを読む' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const screenshotName = `home-${viewport.name}`;
    const screenshotPath = testInfo.outputPath(`${screenshotName}.png`);
    await page.screenshot({ path: screenshotPath });
    await testInfo.attach(screenshotName, { path: screenshotPath, contentType: 'image/png' });
  }
});

test('desktopとmobileで代表ドキュメントが横にはみ出さない', async ({ page }, testInfo) => {
  await page.setViewportSize(visualViewports[0]);
  await page.goto('/docs/administration/api-access');

  for (const viewport of visualViewports) {
    await page.setViewportSize(viewport);

    await expect(page.getByRole('heading', { level: 1, name: 'Testim REST API' })).toBeVisible();
    await expect(page.getByRole('button', { name: '検索' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const screenshotName = `api-access-${viewport.name}`;
    const screenshotPath = testInfo.outputPath(`${screenshotName}.png`);
    await page.screenshot({ path: screenshotPath });
    await testInfo.attach(screenshotName, { path: screenshotPath, contentType: 'image/png' });
  }
});
