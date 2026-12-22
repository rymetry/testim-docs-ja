#!/usr/bin/env node
/**
 * testim-docs-ja を実ブラウザーで検証するためのハーネス。使い方は ../SKILL.md を参照。
 *
 * サーバーは Astro の `--background` + ロックファイル、ブラウザーは Playwright 同梱の
 * `playwright cli` に任せる。このスクリプトが持つのは「自分が起動したものの記録」と
 * 「CLI の成否を終了コードに変換すること」だけ。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const VERIFY_DIR = path.join(ROOT, '.verify');
const STATE_FILE = path.join(VERIFY_DIR, 'state.json');
const BUILD_STAMP_FILE = path.join(VERIFY_DIR, 'build-stamp.json');
const ASTRO_BIN = path.join(ROOT, 'node_modules/astro/bin/astro.mjs');
const PLAYWRIGHT_BIN = path.join(ROOT, 'node_modules/playwright-core/cli.js');
const READY_PATH = '/docs/overview/testim-overview';
const BUILD_INPUTS = [
  'src',
  'public',
  'docs/SIDEBAR_URLS.md',
  'astro.config.mjs',
  'tsconfig.json',
  'package-lock.json',
];
// 本番 GTM に検証アクセスを混ぜない。
const BLOCKED_ORIGINS = [
  'https://www.googletagmanager.com',
  'https://www.google-analytics.com',
  'https://region1.google-analytics.com',
];
const EXPECT_TIMEOUT_MS = 5000;
const DEFAULT_SESSION = 'main';

class VerifyError extends Error {}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const run = (command, args, options = {}) =>
  spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });

const git = (...args) => run('git', args).stdout.trim();

const relative = (file) => path.relative(ROOT, file);

/** astro を呼ぶ。`.env` の BASIC_AUTH_ENABLED=true で SSR になるのを環境変数で上書きする。 */
const astro = (args, options = {}) =>
  run(process.execPath, [ASTRO_BIN, ...args], {
    ...options,
    env: { ...process.env, BASIC_AUTH_ENABLED: 'false', ASTRO_TELEMETRY_DISABLED: '1' },
  });

const lockFile = (mode) => path.join(ROOT, '.astro', `${mode}.json`);

const liveLock = (mode) => {
  const lock = readJson(lockFile(mode));
  return lock && isAlive(lock.pid) ? lock : null;
};

const listenerPids = (port) =>
  run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
    .stdout.split('\n')
    .filter(Boolean);

// `--as=<name>` で選ぶブラウザーセッション。並列に検証するときは機能ごとに分ける。
let sessionName = DEFAULT_SESSION;

const requireState = () => {
  const state = readJson(STATE_FILE);
  if (!state)
    throw new VerifyError('検証用インスタンスがありません。先に launch を実行してください。');
  return state;
};

const sessionId = (state) => `${state.sessionPrefix}${sessionName}`;

const record = (state, title, output) => {
  fs.appendFileSync(
    path.join(state.evidenceDir, `transcript.${sessionName}.log`),
    `[${new Date().toISOString()}] ${title}\n${output.trimEnd()}\n\n`
  );
};

/** ビルド入力の fingerprint。content hash は遅いので path + size + mtime で代用する。 */
const fingerprint = () => {
  const hash = createHash('sha256');
  const visit = (target) => {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(target).sort()) visit(path.join(target, name));
      return;
    }
    hash.update(`${relative(target)}:${stat.size}:${stat.mtimeMs}\n`);
  };
  for (const input of BUILD_INPUTS) visit(path.join(ROOT, input));
  return hash.digest('hex');
};

const distMtime = () => {
  const file = path.join(ROOT, 'dist/index.html');
  return fs.existsSync(file) ? fs.statSync(file).mtimeMs : null;
};

const isBuildFresh = () => {
  const stamp = readJson(BUILD_STAMP_FILE);
  return Boolean(stamp && stamp.distMtime === distMtime() && stamp.fingerprint === fingerprint());
};

const countContentPages = () =>
  fs
    .readdirSync(path.join(ROOT, 'src/content/docs'), { recursive: true })
    .filter((name) => /\.mdx?$/.test(name) && !path.basename(name).startsWith('_')).length;

const parseOptions = (args, defaults) => {
  const options = { ...defaults };
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index].replace(/^--/, '');
    if (!args[index].startsWith('--') || !(key in defaults) || args[index + 1] === undefined) {
      throw new VerifyError(`不明な引数: ${args[index]}`);
    }
    options[key] = args[index + 1];
  }
  return options;
};

const playwrightCli = (args) => {
  const result = run(process.execPath, [PLAYWRIGHT_BIN, 'cli', ...args]);
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

/**
 * `playwright cli` は操作に失敗しても exit 0 を返すため、出力の `### Error` で判定する。
 * `--as` で初めて使うセッションはここで開く。
 */
const pw = (state, args) => {
  let result = playwrightCli([`-s=${sessionId(state)}`, ...args]);
  if (args[0] !== 'open' && /^The browser '.*' is not open/m.test(result.output)) {
    openSession(state);
    result = playwrightCli([`-s=${sessionId(state)}`, ...args]);
  }
  record(state, `pw ${args.join(' ')}`, result.output);
  return {
    ok: result.status === 0 && !/^### Error/m.test(result.output),
    output: result.output,
  };
};

const pwOrThrow = (state, args) => {
  const { ok, output } = pw(state, args);
  if (!ok) throw new VerifyError(`playwright cli ${args.join(' ')}\n${output}`);
  return output;
};

const openSession = (state) =>
  pwOrThrow(state, ['open', `${state.url}/`, `--config=${state.browserConfig}`]);

const openSessions = (state) =>
  JSON.parse(playwrightCli(['list', '--json']).output)
    .browsers.filter(({ status }) => status === 'open')
    .map(({ name }) => name)
    .filter((name) => name.startsWith(state.sessionPrefix));

const http = async (url) => {
  const response = await fetch(url, { redirect: 'manual' });
  return { response, body: await response.text() };
};

const checkReady = async (baseUrl) => {
  const page = await http(`${baseUrl}${READY_PATH}`);
  const search = await http(`${baseUrl}/api/search.json`);
  const docs = search.response.status === 200 ? JSON.parse(search.body) : [];
  const pages = docs.filter(({ type }) => type === 'page').length;
  return {
    pageOk: page.response.status === 200 && page.body.includes('Testim 概要'),
    pages,
    expectedPages: countContentPages(),
  };
};

async function launch(args) {
  const { mode, port } = parseOptions(args, { mode: 'preview', port: '4331' });
  if (!['preview', 'dev'].includes(mode)) throw new VerifyError('--mode は preview か dev です。');
  if (!fs.existsSync(ASTRO_BIN))
    throw new VerifyError('依存がありません。npm ci を実行してください。');
  if (fs.existsSync(STATE_FILE)) {
    throw new VerifyError(
      '前回の検証用インスタンスの記録が残っています。先に cleanup を実行してください。'
    );
  }
  // dist/ と .astro/ は checkout 単位で共有されるので、他人のサーバーがいる間は触らない。
  for (const lockMode of ['dev', 'preview']) {
    const lock = liveLock(lockMode);
    if (lock) {
      throw new VerifyError(
        `この checkout では別の astro ${lockMode} が動いています (${lock.url}, pid ${lock.pid})。` +
          '自分が起動したものでなければ止めず、別の worktree で検証してください。'
      );
    }
  }

  const runId = new Date().toISOString().replace(/[-:]|\.\d+Z/g, '');
  const evidenceDir = path.join(VERIFY_DIR, 'evidence', runId);
  fs.mkdirSync(evidenceDir, { recursive: true });

  if (mode === 'preview' && !isBuildFresh()) {
    console.log('dist/ が古いか未作成なので astro build を実行します (約 40 秒)...');
    const before = fingerprint();
    const build = astro(['build']);
    fs.writeFileSync(path.join(evidenceDir, 'build.log'), `${build.stdout}${build.stderr}`);
    if (build.status !== 0) {
      throw new VerifyError(`astro build が失敗しました: ${relative(evidenceDir)}/build.log`);
    }
    writeJson(BUILD_STAMP_FILE, { fingerprint: before, distMtime: distMtime() });
  }

  const started = astro([mode, '--background', '--host', '127.0.0.1', '--port', port]);
  // 指定 port が使用中だと Astro は黙って次の port に移る。実際の URL はロックから読む。
  const lock = liveLock(mode);
  if (!lock) {
    throw new VerifyError(
      `astro ${mode} が起動しませんでした。\n${started.stdout}${started.stderr}`
    );
  }
  const state = {
    runId,
    mode,
    pid: lock.pid,
    port: lock.port,
    url: lock.url,
    sessionPrefix: `verify-${runId}-`,
    browserConfig: path.join(evidenceDir, 'playwright-cli.json'),
    head: git('rev-parse', 'HEAD'),
    evidenceDir,
  };
  writeJson(STATE_FILE, state);

  try {
    const ready = await checkReady(state.url);
    if (!ready.pageOk || ready.pages !== ready.expectedPages) {
      throw new VerifyError(`起動しましたが使える状態ではありません: ${JSON.stringify(ready)}`);
    }
    writeJson(state.browserConfig, {
      browser: {
        browserName: 'chromium',
        isolated: true,
        launchOptions: { headless: true, channel: 'chromium' },
        contextOptions: { viewport: { width: 1440, height: 900 }, locale: 'ja-JP' },
      },
      network: { blockedOrigins: BLOCKED_ORIGINS },
      outputDir: path.join(evidenceDir, 'raw'),
    });
    openSession(state);
  } catch (error) {
    cleanup();
    throw error;
  }
  console.log(`READY ${state.url} (${mode}, pid ${state.pid})`);
  console.log(`証跡: ${relative(evidenceDir)}`);
}

async function doctor() {
  const state = requireState();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });

  const lock = liveLock(state.mode);
  check('サーバーが生きている', isAlive(state.pid), `pid ${state.pid}`);
  check('Astro のロックが自分のもの', lock?.pid === state.pid, `lock pid ${lock?.pid ?? 'なし'}`);
  const listeners = listenerPids(state.port);
  check('port を自分が listen している', listeners.includes(String(state.pid)), `:${state.port}`);
  try {
    const ready = await checkReady(state.url);
    check('代表ページが 200', ready.pageOk, READY_PATH);
    check(
      '検索インデックスの件数が一致',
      ready.pages === ready.expectedPages,
      `${ready.pages} / Markdown ${ready.expectedPages}`
    );
  } catch (error) {
    check('HTTP 応答', false, error.message);
  }
  if (state.mode === 'preview') {
    check('dist/ が現在のソースと一致', isBuildFresh(), '不一致なら cleanup → launch');
  }
  const head = git('rev-parse', 'HEAD');
  check('起動時と同じ commit', head === state.head, head.slice(0, 8));
  const sessions = openSessions(state);
  check('ブラウザーセッションが開いている', sessions.length > 0, sessions.join(', ') || 'なし');

  for (const { name, ok, detail } of checks)
    console.log(`${ok ? 'OK' : 'NG'}  ${name} (${detail})`);
  if (checks.some(({ ok }) => !ok))
    throw new VerifyError('このインスタンスで検証を続けないでください。');
}

function drive(args) {
  const state = requireState();
  if (['open', 'close', 'close-all', 'kill-all', 'delete-data'].includes(args[0])) {
    throw new VerifyError(`${args[0]} は使わず launch / cleanup に任せてください。`);
  }
  // `/docs/...` だけで移動できるようにする。
  const resolved =
    args[0] === 'goto' && args[1]?.startsWith('/')
      ? ['goto', `${state.url}${args[1]}`, ...args.slice(2)]
      : args;
  const { ok, output } = pw(state, resolved);
  process.stdout.write(output);
  if (!ok) throw new VerifyError('操作に失敗しました。');
}

/** ページ内で評価した式が真になるまで待つ。 */
function expect([expression]) {
  const state = requireState();
  if (!expression) throw new VerifyError('使い方: expect "<JavaScript 式>"');
  const { ok } = pw(state, [
    '--raw',
    'run-code',
    `async page => { await page.waitForFunction(() => Boolean(${expression}), null, { timeout: ${EXPECT_TIMEOUT_MS} }); return true; }`,
  ]);
  if (!ok) throw new VerifyError(`FAIL ${expression}`);
  console.log(`PASS ${expression}`);
}

async function get([target]) {
  const state = requireState();
  if (!target?.startsWith('/')) throw new VerifyError('使い方: get /path');
  const { response, body } = await http(`${state.url}${target}`);
  const headers = [
    'location',
    'content-type',
    'x-frame-options',
    'x-content-type-options',
    'referrer-policy',
  ]
    .filter((name) => response.headers.has(name))
    .map((name) => `${name}: ${response.headers.get(name)}`);
  const output = [`GET ${target} -> ${response.status}`, ...headers, `bytes: ${body.length}`].join(
    '\n'
  );
  record(state, `get ${target}`, output);
  console.log(output);
}

/** 画面・ARIA ツリー・コンソールエラーを同じ瞬間の証跡として残す。 */
function proof([feature, label]) {
  const state = requireState();
  if (![feature, label].every((name) => /^[a-z0-9-]+$/.test(name ?? ''))) {
    throw new VerifyError('使い方: proof <feature> <label> (英小文字・数字・ハイフン)');
  }
  const base = path.join(state.evidenceDir, feature, label);
  fs.mkdirSync(path.dirname(base), { recursive: true });
  pwOrThrow(state, ['snapshot', `--filename=${base}.aria.yml`]);
  pwOrThrow(state, ['screenshot', `--filename=${base}.png`]);
  const page = JSON.parse(
    pwOrThrow(state, [
      '--raw',
      'eval',
      '() => ({ url: location.href, title: document.title, viewport: `${innerWidth}x${innerHeight}` })',
    ])
  );
  const consoleErrors = pwOrThrow(state, ['--raw', 'console', 'error'])
    .split('\n')
    .filter((line) => line.startsWith('[ERROR]'))
    .filter((line) => !BLOCKED_ORIGINS.some((origin) => line.includes(origin)));
  writeJson(`${base}.json`, {
    ...page,
    mode: state.mode,
    commit: state.head,
    dirty: git('status', '--porcelain') !== '',
    capturedAt: new Date().toISOString(),
    consoleErrors,
  });
  console.log(`証跡: ${relative(base)}.{png,aria.yml,json}`);
  console.log(`コンソールエラー: ${consoleErrors.length}`);
  for (const line of consoleErrors) console.log(`  ${line}`);
}

/** この run のセッションと、記録した pid だけを止める。証跡と dist/ は残す。 */
function cleanup() {
  const state = readJson(STATE_FILE);
  if (!state) {
    console.log('片付ける検証用インスタンスはありません。');
    return;
  }
  for (const session of openSessions(state)) playwrightCli([`-s=${session}`, 'close']);
  if (liveLock(state.mode)?.pid === state.pid) {
    astro([state.mode, 'stop']);
  } else if (listenerPids(state.port).includes(String(state.pid))) {
    process.kill(state.pid, 'SIGTERM');
  }
  if (listenerPids(state.port).includes(String(state.pid))) {
    throw new VerifyError(`pid ${state.pid} がまだ :${state.port} を listen しています。`);
  }
  fs.rmSync(STATE_FILE);
  console.log(`停止しました。証跡: ${relative(state.evidenceDir)}`);
}

const commands = { launch, doctor, pw: drive, expect, get, proof, cleanup };
const argv = process.argv.slice(2);
if (/^--as=[a-z0-9-]+$/.test(argv[0] ?? '')) sessionName = argv.shift().slice('--as='.length);
const [name, ...args] = argv;

if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`使い方: verify.mjs [--as=<session>] <${Object.keys(commands).join('|')}> ...`);
  process.exit(2);
}
try {
  await commands[name](args);
} catch (error) {
  if (!(error instanceof VerifyError)) throw error;
  console.error(error.message);
  process.exit(1);
}
