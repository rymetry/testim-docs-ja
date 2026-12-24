#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  BLOCKED_ANALYTICS_ORIGINS,
  VerifyError,
  isCliFailure,
  readServerUrl,
  resolvePwArgs,
  unexpectedErrors,
} from './rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const VERIFY_DIR = path.join(ROOT, '.verify');
const STATE_FILE = path.join(VERIFY_DIR, 'state.json');
const BUILD_STAMP_FILE = path.join(VERIFY_DIR, 'build-stamp.json');
const ASTRO_BIN = path.join(ROOT, 'node_modules/astro/bin/astro.mjs');
const PLAYWRIGHT_BIN = path.join(ROOT, 'node_modules/playwright-core/cli.js');
// Astro の本文キャッシュは remark / rehype プラグインの変更では無効にならない。build は --force で
// 消せるが、dev の --force は既存のサーバーを止めるので、同じファイルを自分で消す。
const DEV_CONTENT_CACHE = path.join(ROOT, '.astro/data-store.json');
const READY_PATH = '/docs/overview/testim-overview';
const BUILD_INPUTS = [
  'src',
  'public',
  'docs/SIDEBAR_URLS.md',
  'snapshots/en/sidebar.json',
  'astro.config.mjs',
  'tsconfig.json',
  'package-lock.json',
];
// dev が起動時にだけ読み、編集しても描画に反映しないもの。
const DEV_STARTUP_INPUTS = ['src/lib', 'astro.config.mjs', 'package-lock.json'];
const EXPECT_TIMEOUT_MS = 5_000;
const SERVER_TIMEOUT_MS = 60_000;
const CLI_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 10_000;

const run = (command, args, options = {}) =>
  spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });

const git = (...args) => run('git', args).stdout.trim();

const relative = (file) => path.relative(ROOT, file);

const readJson = (file) => {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new VerifyError(`${relative(file)} を読めません: ${error.message}`);
  }
};

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temporary, file);
};

const inspectProcess = (pid) => {
  const { stdout } = run('ps', ['-ww', '-o', 'lstart=,command=', '-p', String(pid)], {
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
  });
  const match = stdout.trim().match(/^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/);
  return match ? { start: match[1], command: match[2] } : null;
};

// pid は再利用されるので開始時刻と組で持つ。
const identify = (pid) => ({ pid, start: inspectProcess(pid)?.start });

const isRunning = (id) => Boolean(id?.start) && inspectProcess(id.pid)?.start === id.start;

const sendSignal = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
};

const stopProcessGroup = async (id) => {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    if (!isRunning(id)) return;
    sendSignal(-id.pid, signal);
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (isRunning(id) && Date.now() < deadline) await sleep(100);
  }
  if (isRunning(id)) throw new VerifyError(`サーバー (pid ${id.pid}) を停止できません。`);
};

const findForeignServer = () => {
  for (const mode of ['dev', 'preview']) {
    const lock = readJson(path.join(ROOT, '.astro', `${mode}.json`));
    if (lock && /astro/.test(inspectProcess(lock.pid)?.command ?? '')) return { mode, ...lock };
  }
  return null;
};

const claimRun = (state) => {
  fs.mkdirSync(VERIFY_DIR, { recursive: true });
  const temporary = `${STATE_FILE}.${process.pid}.claim`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
  try {
    fs.linkSync(temporary, STATE_FILE);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = readJson(STATE_FILE);
    const isActive = isRunning(owner?.astro) || isRunning(owner?.launcher);
    throw new VerifyError(
      `この checkout には検証用インスタンスの記録があります (${owner?.url ?? '起動中'}, ${owner?.mode}, ` +
        `${isActive ? '動作中。自分が起動したものでなければ止めない' : '停止済み。cleanup で片付く'})。`
    );
  } finally {
    fs.rmSync(temporary);
  }
};

const requireRunning = () => {
  const state = readJson(STATE_FILE);
  if (state?.status !== 'running') {
    throw new VerifyError('検証用インスタンスがありません。先に launch を実行してください。');
  }
  if (!isRunning(state.astro)) {
    throw new VerifyError(
      `サーバー (pid ${state.astro.pid}) が止まっています。cleanup → launch でやり直してください。`
    );
  }
  return state;
};

const fingerprint = (inputs) => {
  const hash = createHash('sha256');
  const visit = (target) => {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(target).sort()) visit(path.join(target, name));
      return;
    }
    hash.update(`${relative(target)}:${stat.size}:${stat.mtimeMs}\n`);
  };
  for (const input of inputs) visit(path.join(ROOT, input));
  return hash.digest('hex');
};

const distMtime = () => {
  const file = path.join(ROOT, 'dist/index.html');
  return fs.existsSync(file) ? fs.statSync(file).mtimeMs : null;
};

const isBuildFresh = () => {
  const stamp = readJson(BUILD_STAMP_FILE);
  return Boolean(
    stamp && stamp.distMtime === distMtime() && stamp.fingerprint === fingerprint(BUILD_INPUTS)
  );
};

const isRenderingCurrent = (state) =>
  state.mode === 'preview'
    ? isBuildFresh()
    : state.startupFingerprint === fingerprint(DEV_STARTUP_INPUTS);

const staticSiteEnv = {
  ...process.env,
  BASIC_AUTH_ENABLED: 'false',
  ASTRO_TELEMETRY_DISABLED: '1',
};

const startAstro = (state, args, log) => {
  const output = fs.openSync(log, 'w');
  const child = spawn(process.execPath, [ASTRO_BIN, ...args], {
    cwd: ROOT,
    env: staticSiteEnv,
    detached: true,
    stdio: ['ignore', output, output],
  });
  state.astro = identify(child.pid);
  writeJson(STATE_FILE, state);
  return child;
};

const buildSite = async (state) => {
  console.log('dist/ が古いか未作成なので astro build を実行します (約 40 秒)...');
  const before = fingerprint(BUILD_INPUTS);
  const log = path.join(state.evidenceDir, 'build.log');
  const [status] = await once(startAstro(state, ['build', '--force'], log), 'exit');
  if (status !== 0) {
    throw new VerifyError(`astro build が失敗しました: ${relative(log)}`);
  }
  writeJson(BUILD_STAMP_FILE, { fingerprint: before, distMtime: distMtime() });
};

const startServer = async (state, port) => {
  if (state.mode === 'dev') fs.rmSync(DEV_CONTENT_CACHE, { force: true });
  const log = path.join(state.evidenceDir, 'server.log');
  // --ignore-lock: 前面で動く子プロセスになり、利用者の astro dev / preview にも干渉しない。
  startAstro(
    state,
    [state.mode, '--ignore-lock', '--host', '127.0.0.1', '--port', port],
    log
  ).unref();

  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (isRunning(state.astro) && Date.now() < deadline) {
    // 指定 port が使用中だと Astro は次の port に移るので、実際の URL をログから読む。
    const url = readServerUrl(fs.readFileSync(log, 'utf8'));
    if (url) return url;
    await sleep(100);
  }
  throw new VerifyError(`astro ${state.mode} が起動しませんでした: ${relative(log)}`);
};

const http = async (url) => {
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
  });
  return { response, body: await response.text() };
};

const countContentPages = () =>
  fs
    .readdirSync(path.join(ROOT, 'src/content/docs'), { recursive: true })
    .filter((name) => /\.mdx?$/.test(name) && !path.basename(name).startsWith('_')).length;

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

let sessionName = 'main';

const record = (state, title, output) => {
  fs.appendFileSync(
    path.join(state.evidenceDir, `transcript.${sessionName}.log`),
    `[${new Date().toISOString()}] ${title}\n${output.trimEnd()}\n\n`
  );
};

// PLAYWRIGHT_MCP_* は設定ファイルより優先され、計測の遮断を外したり、利用者のブラウザーに接続したりする。
const playwrightEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('PLAYWRIGHT_MCP_'))
);

const playwrightCli = (args) =>
  run(process.execPath, [PLAYWRIGHT_BIN, 'cli', ...args], {
    env: playwrightEnv,
    timeout: CLI_TIMEOUT_MS,
  });

const pw = (state, args) => {
  const result = playwrightCli([`-s=${state.sessionPrefix}${sessionName}`, ...args]);
  record(state, `pw ${args.join(' ')}`, `${result.stdout}${result.stderr}`);
  if (/^The browser '.*' is not open/m.test(`${result.stdout}${result.stderr}`)) {
    return { ...result, closed: true, ok: false };
  }
  return { ...result, closed: false, ok: !isCliFailure(result) };
};

const pwOrThrow = (state, args, label = args.join(' ')) => {
  const result = pw(state, args);
  if (result.closed) {
    throw new VerifyError(
      `セッション ${sessionName} は開いていません。手順の最初の goto からやり直してください。`
    );
  }
  if (!result.ok) {
    throw new VerifyError(`操作に失敗しました: ${label}\n${result.stdout}${result.stderr}`);
  }
  return result.stdout;
};

const openSession = (state) => {
  pwOrThrow(state, ['open', `${state.url}/`, `--config=${state.browserConfig}`]);
  console.log(`セッション ${sessionName} を開きました。`);
};

const runInPage = (state, code, label) =>
  JSON.parse(pwOrThrow(state, ['run-code', code, '--raw'], label));

const openSessions = (state) =>
  JSON.parse(playwrightCli(['list', '--json']).stdout)
    .browsers.filter(({ status }) => status === 'open')
    .map(({ name }) => name)
    .filter((name) => name.startsWith(state.sessionPrefix));

const browserPids = (state) =>
  run('ps', ['-ww', '-axo', 'pid=,command='])
    .stdout.split('\n')
    .filter((line) => line.includes('playwright-core') && line.includes(state.sessionPrefix))
    .map((line) => Number.parseInt(line, 10));

// launch が強制終了されても、起動途中のブラウザーは後から開くので、
// session 名を引数に持つプロセスがなくなるまで続ける。
const closeBrowsers = async (state) => {
  const closeOpenSessions = () => {
    for (const session of openSessions(state)) playwrightCli([`-s=${session}`, 'close']);
  };
  // 同じ session 名で同時に起動すると、一覧に載らず close できないプロセスが残る。
  const terminate = () => {
    for (const pid of browserPids(state)) sendSignal(pid, 'SIGTERM');
  };
  for (const stop of [closeOpenSessions, terminate]) {
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (browserPids(state).length > 0 && Date.now() < deadline) {
      stop();
      await sleep(200);
    }
  }
  const remaining = browserPids(state);
  if (remaining.length > 0) {
    throw new VerifyError(`ブラウザーを閉じられません: pid ${remaining.join(', ')}`);
  }
};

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

async function launch(args) {
  const { mode, port } = parseOptions(args, { mode: 'preview', port: '4331' });
  if (!['preview', 'dev'].includes(mode)) throw new VerifyError('--mode は preview か dev です。');
  if (!/^\d+$/.test(port)) throw new VerifyError('--port は数字です。');
  if (!fs.existsSync(ASTRO_BIN))
    throw new VerifyError('依存がありません。npm ci を実行してください。');
  const foreign = findForeignServer();
  if (foreign) {
    throw new VerifyError(
      `この checkout では別の astro ${foreign.mode} が動いています (${foreign.url}, pid ${foreign.pid})。` +
        '止めずに、別の worktree で検証してください。'
    );
  }

  const runId = `${new Date().toISOString().replace(/[-:]|\.\d+Z/g, '')}-${process.pid}`;
  const evidenceDir = path.join(VERIFY_DIR, 'evidence', runId);
  const state = {
    status: 'starting',
    mode,
    launcher: identify(process.pid),
    astro: null,
    startupFingerprint: fingerprint(DEV_STARTUP_INPUTS),
    url: null,
    sessionPrefix: `verify-${runId}-`,
    browserConfig: path.join(evidenceDir, 'playwright-cli.json'),
    evidenceDir,
  };
  claimRun(state);

  try {
    fs.mkdirSync(evidenceDir, { recursive: true });
    if (mode === 'preview' && !isBuildFresh()) await buildSite(state);
    state.url = await startServer(state, port);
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
      network: { blockedOrigins: BLOCKED_ANALYTICS_ORIGINS },
      outputDir: path.join(evidenceDir, 'raw'),
    });
    openSession(state);
    if (pw(state, ['click', '#verify-must-fail']).ok) {
      throw new VerifyError(
        'playwright cli の失敗を検出できません。rules.mjs の isCliFailure を直してください。'
      );
    }
    writeJson(STATE_FILE, { ...state, status: 'running' });
  } catch (error) {
    await cleanup();
    throw error;
  }
  console.log(`READY ${state.url} (${mode}, pid ${state.astro.pid})`);
  console.log(`証跡: ${relative(evidenceDir)}`);
}

async function doctor() {
  const state = requireRunning();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });

  try {
    const ready = await checkReady(state.url);
    check('代表ページが 200', ready.pageOk, `${state.url}${READY_PATH}`);
    check(
      '検索インデックスの件数が一致',
      ready.pages === ready.expectedPages,
      `${ready.pages} / Markdown ${ready.expectedPages}`
    );
  } catch (error) {
    check('HTTP 応答', false, error.message);
  }
  check('描画が現在のソースと一致', isRenderingCurrent(state), '不一致なら cleanup → launch');
  const sessions = openSessions(state);
  check('ブラウザーセッションが開いている', sessions.length > 0, sessions.join(', ') || 'なし');

  for (const { name, ok, detail } of checks)
    console.log(`${ok ? 'OK' : 'NG'}  ${name} (${detail})`);
  if (checks.some(({ ok }) => !ok))
    throw new VerifyError('このインスタンスで検証を続けないでください。');
}

function drive(rawArgs) {
  const state = requireRunning();
  const { command, args } = resolvePwArgs(rawArgs, state.url);
  if (command === 'goto' && !openSessions(state).includes(`${state.sessionPrefix}${sessionName}`)) {
    openSession(state);
  }
  process.stdout.write(pwOrThrow(state, args));
}

function expect([expression, ...rest]) {
  const state = requireRunning();
  if (!expression || rest.length > 0) {
    throw new VerifyError('使い方: expect "<JavaScript 式>" (式全体を引用符で囲む)');
  }
  // waitForFunction は async の述語が返す Promise を真と見なすので、自分で評価を繰り返す。
  const { ok, actual } = runInPage(
    state,
    `async page => {
      const evaluate = async () => page.url().startsWith('${state.url}/') ? page.evaluate(async () => {
        try {
          const value = await (${expression}
          );
          return { ok: value === true, actual: String(value) };
        } catch (error) {
          return { ok: false, actual: String(error) };
        }
      }).catch((error) => ({ ok: false, actual: String(error) }))
        : { ok: false, actual: '検証対象ではないページを表示中: ' + page.url() };
      const deadline = Date.now() + ${EXPECT_TIMEOUT_MS};
      let result = { ok: false, actual: '時間内に値が決まらない' };
      while (!result.ok && Date.now() < deadline) {
        const timeout = page.waitForTimeout(deadline - Date.now()).then(() => result);
        result = await Promise.race([evaluate(), timeout]);
        if (!result.ok) await page.waitForTimeout(100);
      }
      return result;
    }`,
    `expect ${expression}`
  );
  const verdict = ok ? `PASS ${expression}` : `FAIL ${expression}\n  実際の値: ${actual}`;
  record(state, 'expect', verdict);
  if (!ok) throw new VerifyError(verdict);
  console.log(verdict);
}

async function get([target, ...expectedLines]) {
  const state = requireRunning();
  if (!target?.startsWith('/'))
    throw new VerifyError('使い方: get /path ["status: 200"] ["location: /..."]');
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
  const lines = [`status: ${response.status}`, ...headers, `bytes: ${body.length}`];
  const missing = expectedLines.filter((line) => !lines.includes(line));
  const output = [...lines, ...missing.map((line) => `FAIL 応答にない: ${line}`)].join('\n');
  record(state, `get ${target}`, output);
  console.log(`GET ${target}\n${output}`);
  if (missing.length > 0) throw new VerifyError('応答が期待と違います。');
}

function proof([feature, label, ...flags]) {
  const state = requireRunning();
  const expect404 = flags.includes('--expect-404');
  if (
    ![feature, label].every((name) => /^[a-z0-9-]+$/.test(name ?? '')) ||
    flags.some((flag) => flag !== '--expect-404')
  ) {
    throw new VerifyError(
      '使い方: proof <feature> <label> [--expect-404] (名前は英小文字・数字・ハイフン)'
    );
  }
  if (!isRenderingCurrent(state)) {
    throw new VerifyError(
      '描画が現在のソースと一致しません。cleanup → launch でやり直してください。'
    );
  }
  const base = path.join(state.evidenceDir, feature, label);
  if (readJson(`${base}.json`)?.errors.length > 0) {
    throw new VerifyError(
      `${relative(base)}.json に失敗の記録があります。原因を調べ、cleanup → launch でやり直してください。`
    );
  }
  fs.mkdirSync(path.dirname(base), { recursive: true });
  pwOrThrow(state, ['snapshot', `--filename=${base}.aria.yml`]);
  pwOrThrow(state, ['screenshot', `--filename=${base}.png`]);
  const { consoleErrors, pageErrors, messageCount, ...page } = runInPage(
    state,
    `async page => {
      if (!page.url().startsWith('${state.url}/')) return { url: page.url() };
      const messages = await page.consoleMessages({ filter: 'all' });
      const errors = await page.pageErrors({ filter: 'all' });
      await page.clearConsoleMessages();
      await page.clearPageErrors();
      const { width, height } = page.viewportSize();
      return {
        url: page.url(),
        title: await page.title(),
        viewport: width + 'x' + height,
        messageCount: Math.max(messages.length, errors.length),
        consoleErrors: messages
          .filter((message) => message.type() === 'error')
          .map((message) => ({ text: message.text(), url: message.location().url })),
        pageErrors: errors.map(String),
      };
    }`,
    `proof ${feature} ${label}`
  );
  if (!page.url.startsWith(`${state.url}/`)) {
    throw new VerifyError(`検証対象ではないページを表示中です: ${page.url}`);
  }
  const errors = unexpectedErrors(
    { url: page.url, consoleErrors, pageErrors, messageCount },
    { expect404 }
  );
  writeJson(`${base}.json`, {
    ...page,
    mode: state.mode,
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    capturedAt: new Date().toISOString(),
    errors,
  });
  console.log(`証跡: ${relative(base)}.{png,aria.yml,json}`);
  if (errors.length > 0) {
    throw new VerifyError(`FAIL ページのエラー ${errors.length} 件\n  ${errors.join('\n  ')}`);
  }
}

async function cleanup() {
  const state = readJson(STATE_FILE);
  if (!state) {
    console.log('片付ける検証用インスタンスはありません。');
    return;
  }
  if (
    state.status === 'starting' &&
    state.launcher.pid !== process.pid &&
    isRunning(state.launcher)
  ) {
    throw new VerifyError(
      `launch (pid ${state.launcher.pid}) が実行中です。終わるまで待ってください。`
    );
  }
  await stopProcessGroup(state.astro);
  await closeBrowsers(state);
  fs.rmSync(STATE_FILE, { force: true });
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
