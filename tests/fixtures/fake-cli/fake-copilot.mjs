// Stands in for `copilot` in tests: answers --version, rejects -p/--prompt when piped stdin is used,
// logs { args, input } to $FAKE_LOG, emits session.start, tool.execution_start, assistant.message,
// session.error, and result (including #5692 redacted result.sessionId under REDACT-RESULT-SESSION).
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('GitHub Copilot CLI 1.0.121.'); process.exit(0); }

if (args.includes('-p') || args.includes('--prompt')) {
  console.error('unexpected -p or --prompt flag');
  process.exit(2);
}

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input }) + '\n');

  const resumeArg = args.find((a) => a.startsWith('--resume='));
  const sessionId = resumeArg ? resumeArg.slice('--resume='.length) : 'copilot-ses-1';
  const out = (ev) => console.log(JSON.stringify(ev));

  out({ type: 'session.start', data: { sessionId } });

  if (input.includes('SIGNED-OUT')) {
    out({ type: 'session.error', data: { errorType: 'authentication', message: 'Authentication required. Run copilot to sign in.' } });
    out({ type: 'result', exitCode: 1, sessionId });
    process.exit(1);
  }
  if (input.includes('RATE-LIMITED')) {
    out({ type: 'session.error', data: { errorType: 'quota', message: 'Allowance reached: quota exceeded.' } });
    out({ type: 'result', exitCode: 1, sessionId });
    process.exit(1);
  }

  out({ type: 'tool.execution_start', data: { toolName: 'rg', arguments: { pattern: 'refund' } } });
  out({ type: 'tool.execution_start', data: { toolName: 'view', arguments: { path: 'shop-api/routes/orders.js' } } });
  out({
    type: 'assistant.message',
    data: {
      content: JSON.stringify({
        title: 'Refunds',
        answer: 'Refunds go through [[f:shop-api/routes/orders.js]].',
        items: [{ id: 'f:shop-api/routes/orders.js', note: 'Holds the refund endpoint.' }],
        steps: [],
        followups: ['Who can ask for one?'],
      }),
    },
  });
  out({
    type: 'result',
    exitCode: 0,
    sessionId: input.includes('REDACT-RESULT-SESSION') ? '******' : sessionId,
  });
});
