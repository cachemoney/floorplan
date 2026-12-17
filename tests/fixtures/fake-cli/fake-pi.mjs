// Stands in for `pi` in tests: answers --version, rejects bare `-` positional arg, reads the
// --append-system-prompt instructions file, logs { args, input, instructions } to $FAKE_LOG,
// and emits Pi --mode json events (including exit-0 error stopReason handling).
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.10.0'); process.exit(0); }

if (args.includes('-')) {
  console.error('unexpected bare - positional argument');
  process.exit(2);
}

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const instIdx = args.indexOf('--append-system-prompt');
  const instPath = instIdx >= 0 ? args[instIdx + 1] : '';
  const instructions = instPath && fs.existsSync(instPath) ? fs.readFileSync(instPath, 'utf8') : '';
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input, instructions }) + '\n');

  const out = (ev) => console.log(JSON.stringify(ev));
  out({ type: 'session', version: 3, id: 'pi-ephemeral-1' });

  if (input.includes('SIGNED-OUT')) {
    out({
      type: 'message_end',
      message: { role: 'assistant', content: [], stopReason: 'error', errorMessage: 'No API key found for the selected model.' },
    });
    out({ type: 'agent_settled' });
    process.exit(0);
  }
  if (input.includes('RATE-LIMITED')) {
    out({
      type: 'message_end',
      message: { role: 'assistant', content: [], stopReason: 'error', errorMessage: '429 rate limit exceeded' },
    });
    out({ type: 'agent_settled' });
    process.exit(0);
  }

  out({ type: 'tool_execution_start', toolName: 'grep', args: { pattern: 'refund' } });
  out({ type: 'tool_execution_start', toolName: 'read', args: { path: 'shop-api/routes/orders.js' } });
  const payload = JSON.stringify({
    title: 'Refunds',
    answer: 'Refunds go through [[f:shop-api/routes/orders.js]].',
    items: [{ id: 'f:shop-api/routes/orders.js', note: 'Holds the refund endpoint.' }],
    steps: [],
    followups: ['Who can ask for one?'],
  });
  out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: payload }], stopReason: 'stop' } });
  out({ type: 'agent_end' });
  out({ type: 'agent_settled' });
});
