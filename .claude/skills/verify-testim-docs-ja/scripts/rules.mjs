export class VerifyError extends Error {}

export const BLOCKED_ANALYTICS_ORIGINS = [
  'https://www.googletagmanager.com',
  'https://www.google-analytics.com',
  'https://region1.google-analytics.com',
];

const OUTPUT_FLAGS = new Set(['--raw', '--json']);
const LIFECYCLE_COMMANDS = new Set([
  'open',
  'attach',
  'detach',
  'close',
  'close-all',
  'kill-all',
  'delete-data',
  'install',
  'install-browser',
  'show',
]);

export function resolvePwArgs(args, baseUrl) {
  const commandIndex = args.findIndex((arg) => !OUTPUT_FLAGS.has(arg));
  const command = args[commandIndex];
  if (!command || command.startsWith('-')) {
    throw new VerifyError('使い方: pw [--raw|--json] <command> [args]');
  }
  if (LIFECYCLE_COMMANDS.has(command)) {
    throw new VerifyError(`${command} は使わず launch / cleanup に任せてください。`);
  }
  if (args.some((arg) => /^(-s|--s(ession)?(=|$))/.test(arg))) {
    throw new VerifyError('セッションは verify.mjs の --as=<session> で選んでください。');
  }
  const [target, ...rest] = args.slice(commandIndex + 1);
  const operands =
    command === 'goto' && target?.startsWith('/')
      ? [`${baseUrl}${target}`, ...rest]
      : args.slice(commandIndex + 1);
  // `--raw true kill-all` のように、CLI は出力フラグの直後の true / false を値として読み飛ばす。
  return { command, args: [command, ...operands, ...args.slice(0, commandIndex)] };
}

/** `playwright cli` は操作に失敗しても exit 0 を返すため、出力も見て判定する。 */
export function isCliFailure({ status, stdout }) {
  const isRawEvalException = /^\w*Error\b[\s\S]*?\n {4}at /.test(stdout);
  return (
    status !== 0 ||
    /^### Error/m.test(stdout) ||
    /^\{\s*"isError": true/.test(stdout) ||
    isRawEvalException
  );
}

/** Astro は、同じ checkout で動いている別のサーバーの URL も同じログに書く。 */
export function readServerUrl(log) {
  return log.match(/\bLocal\b[^\n]*?(http:\/\/127\.0\.0\.1:\d+)/)?.[1] ?? null;
}

// Playwright がページごとに保持するメッセージの上限。超えると古いものから消える。
const MESSAGE_LIMIT = 200;

export function unexpectedErrors(
  { url, consoleErrors, pageErrors, messageCount = 0 },
  { expect404 = false } = {}
) {
  const isBlockedAnalytics = (error) =>
    error.text.includes('ERR_BLOCKED_BY_CLIENT') &&
    BLOCKED_ANALYTICS_ORIGINS.some((origin) => error.url.startsWith(`${origin}/`));
  const isDocument404 = (error) => error.url === url && error.text.includes('status of 404');

  const remaining = consoleErrors.filter((error) => !isBlockedAnalytics(error));
  const document404 = expect404 ? remaining.find(isDocument404) : undefined;
  return [
    ...remaining
      .filter((error) => error !== document404)
      .map((error) => (error.url ? `${error.text} (${error.url})` : error.text)),
    ...pageErrors,
    ...(messageCount >= MESSAGE_LIMIT
      ? [`コンソール出力が ${MESSAGE_LIMIT} 件に達し、古いエラーが失われた可能性がある`]
      : []),
    ...(expect404 && !document404 ? ['ページが 404 を返していない'] : []),
  ];
}
