// Stands in for `agy` in tests: answers --version, validates NDJSON stream-json stdin and `-p=`,
// logs { args, input, settings, schema } to $FAKE_LOG, and emits real agy stream-json events.
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.5.32'); process.exit(0); }

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const settingsPath = args[args.indexOf('--settings') + 1];
  const schemaPath = args[args.indexOf('--json-schema') + 1];
  const settings = settingsPath ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : null;
  const schema = schemaPath ? JSON.parse(fs.readFileSync(schemaPath, 'utf8')) : null;

  // Enforce -p= (empty prompt string) so -p never consumes --mode
  if (!args.includes('-p=')) {
    console.error('expected -p= flag without positional prompt');
    process.exit(2);
  }
  if (args[args.indexOf('--input-format') + 1] !== 'stream-json' || args[args.indexOf('--output-format') + 1] !== 'stream-json') {
    console.error('requires stream-json input and output formats');
    process.exit(2);
  }

  let parsed = null;
  const line = input.trim().split('\n')[0] || '';
  try { parsed = JSON.parse(line); } catch {}
  if (!parsed || parsed.event !== 'user' || typeof parsed.message?.content !== 'string') {
    console.error('invalid NDJSON user message');
    process.exit(2);
  }
  const content = parsed.message.content;
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input: content, rawInput: input, settings, schema }) + '\n');

  const convIdx = args.indexOf('--conversation');
  const convId = convIdx >= 0 ? args[convIdx + 1] : 'agy-conv-1';
  const out = (ev) => console.log(JSON.stringify(ev));
  out({ event: 'init', conversation_id: convId, init: { permission_mode: settings?.toolPermission || 'request-review' } });

  if (content.includes('SIGNED-OUT')) {
    out({ event: 'result', result: { conversation_id: convId, status: 'ERROR', error: { message: 'Not logged in. Run agy login.' } } });
    process.exit(1);
  }
  if (content.includes('RATE-LIMITED')) {
    out({ event: 'result', result: { conversation_id: convId, status: 'ERROR', error: { message: 'RESOURCE_EXHAUSTED: quota exceeded' } } });
    process.exit(1);
  }
  if (content.includes('DENIED-ACTION')) {
    out({ event: 'result', result: { conversation_id: convId, status: 'SUCCESS', response: '', denied_actions: [{ action: 'command', display_name: 'Bash' }] } });
    return;
  }

  if (process.env.FAKE_CHANGES && schema?.properties?.architecture) {
    const replies = JSON.parse(fs.readFileSync(process.env.FAKE_CHANGES, 'utf8'));
    const counter = process.env.FAKE_CHANGES + '.n';
    const n = fs.existsSync(counter) ? +fs.readFileSync(counter, 'utf8') : 0;
    fs.writeFileSync(counter, String(n + 1));
    out({ event: 'step_update', step_update: { conversation_id: convId, state: 'ACTIVE', step_type: 'tool', tool_name: 'view_file', tool_info: { parameters: { AbsolutePath: 'floorplan/plan.json' } } } });
    out({ event: 'result', result: { conversation_id: convId, status: 'SUCCESS', structured_output: replies[Math.min(n, replies.length - 1)] } });
    return;
  }

  out({ event: 'step_update', step_update: { conversation_id: convId, state: 'ACTIVE', step_type: 'tool', tool_name: 'grep_search', tool_info: { parameters: { Query: 'refund' } } } });
  out({ event: 'step_update', step_update: { conversation_id: convId, state: 'ACTIVE', step_type: 'tool', tool_name: 'view_file', tool_info: { parameters: { AbsolutePath: 'shop-api/routes/orders.js' } } } });
  out({
    event: 'result',
    result: {
      conversation_id: convId,
      status: 'SUCCESS',
      structured_output: {
        title: 'Refunds',
        answer: 'Refunds go through [[f:shop-api/routes/orders.js]].',
        items: [{ id: 'f:shop-api/routes/orders.js', note: 'Holds the refund endpoint.' }],
        steps: [],
        followups: ['Who can ask for one?'],
      },
    },
  });
});
