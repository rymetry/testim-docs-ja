import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  isCliFailure,
  readServerUrl,
  resolvePwArgs,
  unexpectedErrors,
} from '../../.claude/skills/verify-testim-docs-ja/scripts/rules.mjs';

const BASE = 'http://127.0.0.1:4331';
const BLOCKED_GTM = {
  text: 'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector',
  url: 'https://www.googletagmanager.com/gtm.js?id=GTM-MVHF4WN9',
};
const DOCUMENT_404 = {
  text: 'Failed to load resource: the server responded with a status of 404 (Not Found)',
  url: `${BASE}/missing`,
};

describe('unexpectedErrors', () => {
  const page = { url: `${BASE}/missing`, consoleErrors: [], pageErrors: [] };

  it('reports uncaught page errors as well as console errors', () => {
    const errors = unexpectedErrors({
      ...page,
      consoleErrors: [BLOCKED_GTM, { text: 'logged', url: '' }],
      pageErrors: ["TypeError: Cannot read properties of null (reading 'x')"],
    });

    assert.equal(errors.length, 2);
    assert.match(errors.join('\n'), /logged/);
    assert.match(errors.join('\n'), /TypeError/);
  });

  it('ignores only the analytics requests that the run itself blocks', () => {
    assert.deepEqual(unexpectedErrors({ ...page, consoleErrors: [BLOCKED_GTM] }), []);
    assert.equal(
      unexpectedErrors({
        ...page,
        consoleErrors: [{ ...BLOCKED_GTM, url: `${BASE}/_astro/app.js` }],
      }).length,
      1
    );
    assert.equal(
      unexpectedErrors({
        ...page,
        consoleErrors: [{ text: 'gtm crashed', url: BLOCKED_GTM.url }],
      }).length,
      1
    );
  });

  it('accepts the 404 of the document itself only when it is expected', () => {
    assert.equal(unexpectedErrors({ ...page, consoleErrors: [DOCUMENT_404] }).length, 1);
    assert.deepEqual(
      unexpectedErrors({ ...page, consoleErrors: [DOCUMENT_404] }, { expect404: true }),
      []
    );
  });

  it('still reports a missing asset when the document 404 is expected', () => {
    const asset = { ...DOCUMENT_404, url: `${BASE}/images/missing.png` };

    const errors = unexpectedErrors(
      { ...page, consoleErrors: [DOCUMENT_404, asset] },
      { expect404: true }
    );

    assert.equal(errors.length, 1);
    assert.match(errors[0], /missing\.png/);
  });

  it('reports that older errors may be lost when the browser drops messages', () => {
    assert.equal(unexpectedErrors({ ...page, messageCount: 199 }).length, 0);
    assert.equal(unexpectedErrors({ ...page, messageCount: 200 }).length, 1);
  });

  it('reports an expected 404 that did not happen', () => {
    const asset = { ...DOCUMENT_404, url: `${BASE}/images/missing.png` };
    const otherDocumentError = { ...DOCUMENT_404, text: 'logged by the page' };

    assert.equal(unexpectedErrors(page, { expect404: true }).length, 1);
    for (const error of [asset, otherDocumentError]) {
      const errors = unexpectedErrors({ ...page, consoleErrors: [error] }, { expect404: true });
      assert.equal(errors.length, 2);
    }
  });
});

describe('resolvePwArgs', () => {
  it('resolves site paths against the running instance, with or without output flags', () => {
    assert.deepEqual(resolvePwArgs(['goto', '/docs/a'], BASE), {
      command: 'goto',
      args: ['goto', `${BASE}/docs/a`],
    });
    assert.deepEqual(resolvePwArgs(['--raw', 'goto', '/docs/a'], BASE), {
      command: 'goto',
      args: ['goto', `${BASE}/docs/a`, '--raw'],
    });
  });

  it('keeps an output flag from hiding the command behind a boolean value', () => {
    const { args } = resolvePwArgs(['--raw', 'true', 'kill-all'], BASE);

    assert.equal(args[0], 'true');
  });

  it('leaves a leading slash alone outside goto', () => {
    assert.deepEqual(resolvePwArgs(['type', '/docs/a'], BASE).args, ['type', '/docs/a']);
  });

  it('leaves the arguments of other commands untouched', () => {
    assert.deepEqual(resolvePwArgs(['eval', '() => "/docs/a"', 'e1'], BASE), {
      command: 'eval',
      args: ['eval', '() => "/docs/a"', 'e1'],
    });
  });

  for (const command of [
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
  ]) {
    it(`rejects ${command}, also behind an output flag`, () => {
      assert.throws(() => resolvePwArgs([command], BASE));
      assert.throws(() => resolvePwArgs(['--raw', command], BASE));
      assert.throws(() => resolvePwArgs(['--json', command], BASE));
    });
  }

  it('rejects a session override in any position', () => {
    assert.throws(() => resolvePwArgs(['-s=other', 'click', 'e1'], BASE));
    assert.throws(() => resolvePwArgs(['click', 'e1', '-s=other'], BASE));
    assert.throws(() => resolvePwArgs(['click', 'e1', '--session', 'other'], BASE));
    assert.throws(() => resolvePwArgs(['click', 'e1', '--s=other'], BASE));
    assert.throws(() => resolvePwArgs(['click', 'e1', '-sother'], BASE));
  });

  it('rejects a missing command', () => {
    assert.throws(() => resolvePwArgs([], BASE));
    assert.throws(() => resolvePwArgs(['--raw'], BASE));
  });
});

describe('isCliFailure', () => {
  it('detects failures that playwright cli reports with exit code 0', () => {
    assert.equal(isCliFailure({ status: 0, stdout: '### Error\nError: no match\n' }), true);
    assert.equal(
      isCliFailure({ status: 0, stdout: '{\n  "isError": true,\n  "error": "Error: no match"\n}' }),
      true
    );
  });

  it('detects an exception that eval prints without a marker in raw mode', () => {
    const stdout =
      'Error: boom\n    at eval (eval at <anonymous> (eval at evaluate (:303:30)), <anonymous>:1:16)\n';

    assert.equal(isCliFailure({ status: 0, stdout }), true);
  });

  it('accepts successful output, including page text that mentions errors', () => {
    assert.equal(isCliFailure({ status: 0, stdout: '### Page\n- Page URL: /\n' }), false);
    assert.equal(isCliFailure({ status: 0, stdout: '"### Error"\n' }), false);
    assert.equal(isCliFailure({ status: 0, stdout: '' }), false);
    assert.equal(isCliFailure({ status: 0, stdout: '"Error: boom\\n    at x"\n' }), false);
    assert.equal(
      isCliFailure({ status: 0, stdout: 'Total messages: 1 (Errors: 1)\n\nError: x\n    at y\n' }),
      false
    );
  });

  it('treats a non-zero exit as a failure', () => {
    assert.equal(isCliFailure({ status: 1, stdout: '' }), true);
  });
});

describe('readServerUrl', () => {
  const ready =
    '{"message":" astro  v7.4.14 ready in 26 ms\\n┃ Local    http://127.0.0.1:4333/","level":"info"}\n';

  it('reads the URL that the server itself listens on', () => {
    assert.equal(readServerUrl(ready), 'http://127.0.0.1:4333');
    assert.equal(
      readServerUrl('\u001b[2m┃\u001b[22m Local    \u001b[36mhttp://127.0.0.1:4334/\u001b[39m\n'),
      'http://127.0.0.1:4334'
    );
  });

  it('ignores the URL of another server that Astro mentions first', () => {
    const notice =
      'Starting a new dev server alongside the one already running at http://127.0.0.1:4390/ (pid 1).\n';

    assert.equal(readServerUrl(notice), null);
    assert.equal(readServerUrl(notice + ready), 'http://127.0.0.1:4333');
  });
});
