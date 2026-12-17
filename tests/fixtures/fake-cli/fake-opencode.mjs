// Stands in for `opencode` in tests: answers --version, logs { args, input, config, scrubbedEnv }
// to $FAKE_LOG, emits OpenCode --format json events (step_start, tool_use, text, step_finish),
// and exits 0 without a separate result event.
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('opencode v2.5.1-test'); process.exit(0); }

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let config = null;
  try { config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || 'null'); } catch {}
  const scrubbedEnv = {
    OPENCODE: process.env.OPENCODE ?? null,
    OPENCODE_SESSION_ID: process.env.OPENCODE_SESSION_ID ?? null,
    OPENCODE_CLIENT: process.env.OPENCODE_CLIENT ?? null,
    AI_AGENT: process.env.AI_AGENT ?? null,
  };
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input, config, scrubbedEnv }) + '\n');

  const sesIdx = args.indexOf('--session');
  const sessionID = sesIdx >= 0 ? args[sesIdx + 1] : 'ses_opencode_1';
  const out = (ev) => console.log(JSON.stringify(ev));

  if (input.includes('SIGNED-OUT')) {
    out({ type: 'error', sessionID, error: { type: 'provider.auth', message: 'provider.auth: Not authenticated' } });
    process.exit(1);
  }
  if (input.includes('RATE-LIMITED')) {
    out({ type: 'error', sessionID, error: { type: 'provider.quota', message: 'provider.quota: Quota limit reached' } });
    process.exit(1);
  }

  out({ type: 'step_start', sessionID, part: { type: 'step-start' } });
  out({ type: 'tool_use', sessionID, part: { type: 'tool', tool: 'bash', state: { input: { command: 'node floorplan/query.mjs overview' } } } });
  out({ type: 'tool_use', sessionID, part: { type: 'tool', tool: 'read', state: { input: { filePath: 'shop-api/routes/orders.js' } } } });
  out({
    type: 'text',
    sessionID,
    part: {
      type: 'text',
      text: JSON.stringify({
        title: 'Refunds',
        answer: 'Refunds go through [[f:shop-api/routes/orders.js]].',
        items: [{ id: 'f:shop-api/routes/orders.js', note: 'Holds the refund endpoint.' }],
        steps: [],
        followups: ['Who can ask for one?'],
      }),
    },
  });
  out({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } });
});
