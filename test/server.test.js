import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createSignal1989Server } from '../src/server.js';

function waitForLastText(ws, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WS reply'));
    }, timeoutMs);
    const onMsg = (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'text') {
        chunks.push(m.token);
        if (m.last) {
          const full = chunks.join('');
          chunks.length = 0;
          if (predicate(full)) {
            clearTimeout(timer);
            ws.off('message', onMsg);
            resolve(full);
          }
        }
      }
    };
    ws.on('message', onMsg);
  });
}

test('Signal 1989: health, TwiML, DTMF 148 & 404 clues, power reroute, interrupt, beacon unlock 1989', async () => {
  const { server } = createSignal1989Server({ tokenDelayMs: 4 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health & TwiML
    const health = await (await fetch(`${baseUrl}/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'signal-1989-voice');

    const twiml = await (await fetch(`${baseUrl}/twiml`, { method: 'POST' })).text();
    assert.match(twiml, /<ConversationRelay/);
    assert.match(twiml, /dtmfDetection="true"/);
    assert.match(twiml, /interruptible="true"/);

    // 2. Connect WS & setup
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((r) => ws.once('open', r));

    const welcomeP = waitForLastText(ws, (t) => t.includes('Estación Cóndor'));
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-SIG-1' }));
    await welcomeP;

    // 3. DTMF tune 148#
    const f148P = waitForLastText(ws, (t) => /148|one-nine|uno-nueve/i.test(t));
    for (const d of '148#') ws.send(JSON.stringify({ type: 'dtmf', digit: d }));
    const f148 = await f148P;
    assert.match(f148, /148/);

    // 4. DTMF tune 404#
    const f404P = waitForLastText(ws, (t) => /404|eight-nine|ocho-nueve/i.test(t));
    for (const d of '404#') ws.send(JSON.stringify({ type: 'dtmf', digit: d }));
    const f404 = await f404P;
    assert.match(f404, /404/);

    // 5. Prompt reroute power to beacon
    const powP = waitForLastText(ws, (t) => /beacon|baliza/i.test(t));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Reroute power to the emergency beacon!' }));
    await powP;

    // 6. Interrupt barge-in reaction
    const intP = waitForLastText(ws, (t) => /static|est[aá]tica/i.test(t));
    ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Hold on' }));
    await intP;

    // 7. DTMF override 1989 unlocks beacon
    const winP = waitForLastText(ws, (t) => /1989/.test(t));
    for (const d of '1989') ws.send(JSON.stringify({ type: 'dtmf', digit: d }));
    await winP;

    ws.close();
    await new Promise((r) => setTimeout(r, 60));

    // 8. Verify state
    const api = await (await fetch(`${baseUrl}/api/state`)).json();
    assert.equal(api.state.beaconUnlocked, true);
    assert.equal(api.state.powerMode, 'beacon');
    assert.ok(api.state.discoveredClues.length >= 3);
    assert.ok(api.interruptCount >= 1);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
