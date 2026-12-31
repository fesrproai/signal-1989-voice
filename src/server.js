import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  createInitialGameState,
  tuneRadioFrequency,
  unlockEmergencyBeacon,
  generateNpcReply,
} from './game-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const WELCOME_GREETING =
  'Break... break... is someone on the line? Aquí Matías Vega desde Estación Cóndor, Andes, 1989. Battery is at 38 percent. Dial 148 or 404 on your keypad, or talk to me now!';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTwiml(req) {
  let wsUrl = process.env.PUBLIC_WS_URL;
  if (!wsUrl) {
    const protoHeader = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const isSecure = protoHeader === 'https' || Boolean(req.socket?.encrypted);
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3002';
    wsUrl = `${isSecure ? 'wss' : 'ws'}://${host}/ws`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="${escapeXml(wsUrl)}" welcomeGreeting="${escapeXml(WELCOME_GREETING)}" dtmfDetection="true" interruptible="true" />
  </Connect>
</Response>`;
}

export function createSignal1989Server({ tokenDelayMs = 18 } = {}) {
  const sseClients = new Set();
  let currentState = createInitialGameState('STANDBY');
  const transcript = [];
  const toolLog = [];
  const interrupts = [];
  let activeCallCount = 0;

  function snapshot() {
    return {
      service: 'signal-1989-voice',
      activeCallCount,
      state: currentState,
      interruptCount: interrupts.length,
      transcript: transcript.slice(-40),
      toolLog: toolLog.slice(-20),
      interrupts: interrupts.slice(-15),
    };
  }

  function broadcast() {
    const msg = `event: state\ndata: ${JSON.stringify(snapshot())}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(msg);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function pushTranscript(entry) {
    transcript.push({ ...entry, at: new Date().toISOString() });
    if (transcript.length > 100) transcript.shift();
    broadcast();
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'signal-1989-voice',
          activeCalls: activeCallCount,
          beaconUnlocked: currentState.beaconUnlocked,
        })
      );
      return;
    }

    if (url.pathname === '/twiml' && (req.method === 'POST' || req.method === 'GET')) {
      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      res.end(buildTwiml(req));
      return;
    }

    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(snapshot()));
      return;
    }

    if (url.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: state\ndata: ${JSON.stringify(snapshot())}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const file = path.join(PUBLIC_DIR, 'index.html');
      if (fs.existsSync(file)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(file));
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    activeCallCount += 1;
    let callState = createInitialGameState(`SIM-${Date.now()}`);
    currentState = callState;
    let dtmfBuffer = '';
    let activeAbort = null;
    let dtmfTimer = null;

    const sendJson = (obj) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
    };

    const flushDtmf = (forced = false) => {
      if (dtmfTimer) {
        clearTimeout(dtmfTimer);
        dtmfTimer = null;
      }
      if (!dtmfBuffer) return;
      const digits = dtmfBuffer;
      if (!forced && digits.length < 4) return;
      dtmfBuffer = '';

      let out;
      if (digits.length === 4) {
        out = unlockEmergencyBeacon(callState, digits);
        toolLog.push({ name: 'unlockEmergencyBeacon', input: { code: digits, via: 'dtmf' }, output: out, at: new Date().toISOString() });
      } else {
        out = tuneRadioFrequency(callState, digits);
        toolLog.push({ name: 'tuneRadioFrequency', input: { freq: digits, via: 'dtmf' }, output: out, at: new Date().toISOString() });
      }
      sendJson({ type: 'text', token: out.message, last: true });
      pushTranscript({ role: 'npc', text: out.message, source: 'dtmf' });
    };

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'setup') {
        callState = createInitialGameState(msg.callSid || callState.callSid);
        currentState = callState;
        dtmfBuffer = '';
        pushTranscript({ role: 'system', text: `Radio link established (${callState.callSid})` });
        sendJson({ type: 'text', token: WELCOME_GREETING, last: true });
        return;
      }

      if (msg.type === 'interrupt') {
        if (activeAbort) {
          activeAbort.abort();
          activeAbort = null;
        }
        interrupts.push({
          callSid: callState.callSid,
          utteranceUntilInterrupt: msg.utteranceUntilInterrupt || '',
          at: new Date().toISOString(),
        });
        const ack =
          callState.lang === 'es'
            ? '—¡Espera, se cortó la estática! Te escucho, dime rápido.'
            : '—Whoa, cutting out on the static! I hear you, go ahead—make it quick.';
        pushTranscript({ role: 'interrupt', text: `Caller broke in (${msg.utteranceUntilInterrupt || 'mid-transmission'})` });
        sendJson({ type: 'text', token: ack, last: true });
        pushTranscript({ role: 'npc', text: ack, source: 'barge_in_ack' });
        return;
      }

      if (msg.type === 'dtmf') {
        const digit = String(msg.digit || '');
        pushTranscript({ role: 'dtmf', text: digit });
        if (digit === '*') {
          dtmfBuffer = '';
          if (dtmfTimer) clearTimeout(dtmfTimer);
          broadcast();
          return;
        }
        if (digit === '#') {
          flushDtmf(true);
          return;
        }
        if (/^\d$/.test(digit)) {
          dtmfBuffer += digit;
          if (dtmfBuffer.length === 4) {
            flushDtmf(true);
          } else {
            if (dtmfTimer) clearTimeout(dtmfTimer);
            // Auto-tune 3-digit frequencies after brief pause
            if (dtmfBuffer.length === 3) {
              dtmfTimer = setTimeout(() => flushDtmf(true), 450);
            }
            broadcast();
          }
        }
        return;
      }

      if (msg.type === 'prompt') {
        const voicePrompt = String(msg.voicePrompt || '').trim();
        if (!voicePrompt) return;
        if (activeAbort) activeAbort.abort();
        const controller = new AbortController();
        activeAbort = controller;
        pushTranscript({ role: 'user', text: voicePrompt });

        try {
          const result = await generateNpcReply({
            prompt: voicePrompt,
            state: callState,
            signal: controller.signal,
            tokenDelayMs,
            onToolCall: (evt) => {
              toolLog.push(evt);
              if (toolLog.length > 40) toolLog.shift();
              broadcast();
            },
            onToken: (token, last) => sendJson({ type: 'text', token, last }),
          });
          if (activeAbort === controller) activeAbort = null;
          pushTranscript({ role: 'npc', text: result.text, provider: result.provider });
        } catch (err) {
          if (activeAbort === controller) activeAbort = null;
          if (err.name !== 'AbortError') {
            sendJson({ type: 'text', token: 'Static drowned you out—say again!', last: true });
          }
        }
      }
    });

    ws.on('close', () => {
      activeCallCount = Math.max(0, activeCallCount - 1);
      if (activeAbort) activeAbort.abort();
      if (dtmfTimer) clearTimeout(dtmfTimer);
      broadcast();
    });
  });

  return { server, wss, snapshot };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3002);
  const { server } = createSignal1989Server();
  server.listen(port, () => {
    console.log(`Signal 1989 listening on http://localhost:${port}`);
    console.log(`Twilio TwiML webhook: POST http://localhost:${port}/twiml`);
    console.log(`ConversationRelay WS: ws://localhost:${port}/ws`);
  });
}
