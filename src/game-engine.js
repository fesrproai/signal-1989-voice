export const OVERRIDE_CODE = '1989';

export function createInitialGameState(callSid = 'SIM-LOCAL') {
  return {
    callSid,
    operatorName: 'Matías Vega',
    station: 'Estación Cóndor (4,100 m · Chilean Andes)',
    year: 1989,
    batteryPct: 38,
    cabinTempC: -9,
    stormKmh: 115,
    tunedFreq: '121.5',
    powerMode: 'balanced', // balanced | heater | radio | beacon
    discoveredClues: [],
    codeParts: { first: null, second: null },
    beaconUnlocked: false,
    failed: false,
    lang: 'en',
    turnCount: 0,
    startedAt: new Date().toISOString(),
  };
}

export function detectLanguage(text) {
  const s = (text || '').toLowerCase();
  const esHits = (s.match(/\b(hola|estaci[oó]n|bater[ií]a|fr[ií]o|temp|calefacci[oó]n|radio|frecuencia|baliza|energ[ií]a|desv[ií]a|c[oó]digo|rescate|tormenta|mat[ií]as|ayuda|dime|sintoniza|estado|por|favor|qu[eé])\b/g) || []).length;
  const enHits = (s.match(/\b(hello|hi|station|battery|cold|temp|heat|heater|radio|freq|frequency|beacon|power|reroute|route|code|rescue|storm|matias|help|status|tune|what|please|turn)\b/g) || []).length;
  return esHits > enHits ? 'es' : 'en';
}

function addClue(state, clue) {
  if (!state.discoveredClues.includes(clue)) {
    state.discoveredClues.push(clue);
  }
}

function tickEnvironment(state, drain = 2) {
  if (state.beaconUnlocked || state.failed) return;
  state.turnCount += 1;
  const modeDrain =
    state.powerMode === 'beacon' ? 3 :
    state.powerMode === 'heater' ? 3 :
    state.powerMode === 'radio' ? 2 : 1;
  state.batteryPct = Math.max(0, state.batteryPct - Math.max(drain, modeDrain));

  if (state.powerMode === 'heater') {
    state.cabinTempC = Math.min(2, state.cabinTempC + 2);
  } else {
    state.cabinTempC = Math.max(-24, state.cabinTempC - 1);
  }
  state.stormKmh = Math.min(145, 110 + ((state.turnCount * 7) % 30));

  if (state.batteryPct <= 0) {
    state.failed = true;
  }
}

export function checkStationTelemetry(state) {
  return {
    batteryPct: state.batteryPct,
    cabinTempC: state.cabinTempC,
    stormKmh: state.stormKmh,
    tunedFreq: state.tunedFreq,
    powerMode: state.powerMode,
    beaconUnlocked: state.beaconUnlocked,
    discoveredClues: state.discoveredClues.slice(),
  };
}

export function tuneRadioFrequency(state, rawFreq) {
  const freq = String(rawFreq || '').replace(/[^\d.]/g, '');
  const shortFreq = freq.slice(0, 3);
  state.tunedFreq = freq || state.tunedFreq;
  tickEnvironment(state, 1);

  if (shortFreq === '148') {
    state.codeParts.first = '19';
    addClue(state, 'FREQ 148: Override prefix = 19');
    return {
      ok: true,
      freq: state.tunedFreq,
      clue: 'prefix_19',
      message:
        state.lang === 'es'
          ? '¡Copiado! En 148 hay una cinta del refugio norte: el primer par del código de baliza es uno-nueve. Falta el canal de respaldo 404.'
          : 'Wait—static is clearing on 148! An automated tape from North Shelter reads: beacon prefix is one-nine. Now try backup channel four-zero-four.',
    };
  }

  if (shortFreq === '404') {
    state.codeParts.second = '89';
    addClue(state, 'FREQ 404: Override suffix = 89');
    return {
      ok: true,
      freq: state.tunedFreq,
      clue: 'suffix_89',
      message:
        state.lang === 'es'
          ? '¡Lo tengo! En 404 el repetidor dice: últimos dos dígitos ocho-nueve. Junto al prefijo deberías tener el código completo de 4 dígitos.'
          : 'Got it! Channel 404 repeater is repeating: final two digits eight-nine. Combine both halves and punch the four-digit override code on your keypad.',
    };
  }

  return {
    ok: true,
    freq: state.tunedFreq,
    clue: null,
    message:
      state.lang === 'es'
        ? `Sintonizado en ${state.tunedFreq}, solo estática. La bitácora vieja menciona los canales 148 y 404. Batería en ${state.batteryPct} por ciento.`
        : `Tuned to ${state.tunedFreq}, nothing but wind and static. My torn logbook points to channels 148 and 404. Battery is at ${state.batteryPct} percent.`,
  };
}

export function reroutePower(state, subsystem) {
  const mode = String(subsystem || '').toLowerCase();
  const valid = ['balanced', 'heater', 'radio', 'beacon'];
  const chosen = valid.includes(mode) ? mode : 'balanced';
  state.powerMode = chosen;
  tickEnvironment(state, 1);

  if (chosen === 'beacon') {
    addClue(state, 'POWER: Emergency beacon armed');
    return {
      ok: true,
      powerMode: chosen,
      message:
        state.lang === 'es'
          ? `Energía desviada a la baliza de emergencia. Batería al ${state.batteryPct} por ciento, cabina a ${state.cabinTempC} grados. Ahora marca el código de 4 dígitos para activarla.`
          : `Power rerouted to the emergency beacon! Battery is ${state.batteryPct} percent, cabin at ${state.cabinTempC} degrees. Enter the four-digit override code on your keypad to transmit.`,
    };
  }
  if (chosen === 'heater') {
    return {
      ok: true,
      powerMode: chosen,
      message:
        state.lang === 'es'
          ? `Calefacción arriba. La cabina subió a ${state.cabinTempC} grados, pero la batería bajó a ${state.batteryPct} por ciento.`
          : `Heater online. Cabin rose to ${state.cabinTempC} degrees, though battery dropped to ${state.batteryPct} percent.`,
    };
  }
  if (chosen === 'radio') {
    return {
      ok: true,
      powerMode: chosen,
      message:
        state.lang === 'es'
          ? `Potencia desviada a la radio. Señal más nítida. Prueba los canales 148 o 404 en el teclado.`
          : `Power routed to the radio array. Signal is sharper now—dial 148 or 404 on your keypad.`,
    };
  }
  return {
    ok: true,
    powerMode: chosen,
    message:
      state.lang === 'es'
        ? `Energía en modo equilibrado. Batería ${state.batteryPct} por ciento, temperatura ${state.cabinTempC} grados.`
        : `Power set to balanced. Battery ${state.batteryPct} percent, cabin ${state.cabinTempC} degrees.`,
  };
}

export function unlockEmergencyBeacon(state, code) {
  const clean = String(code || '').replace(/\D/g, '').slice(0, 4);
  tickEnvironment(state, 1);

  if (clean !== OVERRIDE_CODE) {
    return {
      ok: false,
      beaconUnlocked: false,
      message:
        state.lang === 'es'
          ? `Código ${clean} rechazado por la consola. Escucha las frecuencias 148 y 404 para armar los 4 dígitos reales.`
          : `Console rejected code ${clean}. Check frequencies 148 and 404 for the real four-digit override.`,
    };
  }

  if (state.powerMode !== 'beacon' && state.batteryPct < 15) {
    return {
      ok: false,
      beaconUnlocked: false,
      message:
        state.lang === 'es'
          ? 'El código es correcto, ¡pero falta energía! Pídeme desviar la energía a la baliza primero.'
          : 'Code accepted, but power is too low! Tell me to reroute power to the beacon first.',
    };
  }

  state.beaconUnlocked = true;
  state.powerMode = 'beacon';
  addClue(state, 'RESCUE SIGNAL LIVE: Code 1989 verified');
  return {
    ok: true,
    beaconUnlocked: true,
    message:
      state.lang === 'es'
        ? '¡Luz verde! La baliza de Estación Cóndor está transmitiendo en código 1989. ¡El equipo de rescate acaba de confirmar nuestra señal! Gracias por sacarme de aquí.'
        : 'Green light! Estación Cóndor emergency beacon is live on override 1989! Rescue dispatch just confirmed our ping. You saved my life up here!',
  };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}

async function streamTokens(text, onToken, signal, delayMs = 18) {
  const words = text.split(/(\s+)/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onToken(words[i], false);
    if (delayMs > 0 && i < words.length - 1) await sleep(delayMs, signal);
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  onToken('', true);
  return text;
}

async function tryExternalLlmStream({ prompt, state, fallbackContext, onToken, signal }) {
  const groqKey = process.env.GROQ_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const apiKey = groqKey || openaiKey;
  if (!apiKey) return null;

  const endpoint = groqKey
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.openai.com/openai/v1/chat/completions';
  const model = groqKey
    ? process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
    : process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      stream: true,
      max_tokens: 130,
      temperature: 0.55,
      messages: [
        {
          role: 'system',
          content:
            'You are Matías Vega, a tense radio operator trapped at Estación Cóndor (4,100 m, Chilean Andes, 1989). ' +
            'Speak in the caller language in 1-2 short dramatic radio sentences (under 45 words, no markdown). ' +
            `State: ${JSON.stringify(checkStationTelemetry(state))}. Tool note: ${fallbackContext}`,
        },
        { role: 'user', content: prompt },
      ],
    }),
    signal,
  });
  if (!res.ok || !res.body) return null;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          onToken(delta, false);
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }
  onToken('', true);
  return full.trim();
}

export async function generateNpcReply({
  prompt,
  state,
  onToken,
  onToolCall,
  signal,
  tokenDelayMs = 18,
}) {
  state.lang = detectLanguage(prompt);
  const lower = (prompt || '').toLowerCase();
  const logTool = (name, input, output) => onToolCall?.({ name, input, output, at: new Date().toISOString() });

  let reply = '';
  const freqMatch = lower.match(/\b(148|404|121\.5|\d{3})\b/);
  const codeMatch = lower.match(/\b(\d{4})\b/);

  if (codeMatch && /code|codigo|c[oó]digo|beacon|baliza|unlock|activ|override/.test(lower)) {
    const out = unlockEmergencyBeacon(state, codeMatch[1]);
    logTool('unlockEmergencyBeacon', { code: codeMatch[1] }, out);
    reply = out.message;
  } else if (/beacon|baliza/.test(lower) && /power|reroute|route|switch|energ|desv|pon|activar|arm/.test(lower)) {
    const out = reroutePower(state, 'beacon');
    logTool('reroutePower', { subsystem: 'beacon' }, out);
    reply = out.message;
  } else if (/heat|heater|warm|cold|calef|fr[ií]o/.test(lower) && /power|reroute|turn|energ|desv|prend|encend/.test(lower)) {
    const out = reroutePower(state, 'heater');
    logTool('reroutePower', { subsystem: 'heater' }, out);
    reply = out.message;
  } else if (/radio/.test(lower) && /power|reroute|energ|desv|boost/.test(lower)) {
    const out = reroutePower(state, 'radio');
    logTool('reroutePower', { subsystem: 'radio' }, out);
    reply = out.message;
  } else if (/balanc|equilibr/.test(lower)) {
    const out = reroutePower(state, 'balanced');
    logTool('reroutePower', { subsystem: 'balanced' }, out);
    reply = out.message;
  } else if (freqMatch && /tune|freq|channel|canal|sinton|escuch|try|prueba/.test(lower)) {
    const out = tuneRadioFrequency(state, freqMatch[1]);
    logTool('tuneRadioFrequency', { freq: freqMatch[1] }, out);
    reply = out.message;
  } else if (/status|telemetry|battery|temp|storm|estado|bater|temp|tormenta|como estas|c[oó]mo est[aá]s/.test(lower)) {
    tickEnvironment(state, 1);
    const t = checkStationTelemetry(state);
    logTool('checkStationTelemetry', {}, t);
    reply =
      state.lang === 'es'
        ? `Aquí Matías. Batería al ${t.batteryPct} por ciento, cabina a ${t.cabinTempC} grados, viento de ${t.stormKmh} kilómetros por hora, modo ${t.powerMode}. Prueba las frecuencias 148 y 404 en el teclado.`
        : `Matías here. Battery is ${t.batteryPct} percent, cabin at ${t.cabinTempC} degrees, winds ${t.stormKmh} kilometers per hour, power mode ${t.powerMode}. Try frequencies 148 and 404 on your keypad.`;
  } else {
    tickEnvironment(state, 1);
    const t = checkStationTelemetry(state);
    logTool('checkStationTelemetry', {}, t);
    reply =
      state.lang === 'es'
        ? `¡Me copias! Soy Matías Vega desde Estación Cóndor, 1989. La tormenta nos dejó con ${t.batteryPct} por ciento de batería. Marca 148 y 404 para hallar el código, luego pídeme desviar energía a la baliza.`
        : `You're coming through! This is Matías Vega at Estación Cóndor, 1989. Battery is down to ${t.batteryPct} percent. Dial 148 and 404 on your keypad to piece together the override code, then tell me to reroute power to the beacon.`;
  }

  try {
    const streamed = await tryExternalLlmStream({
      prompt,
      state,
      fallbackContext: reply,
      onToken,
      signal,
    });
    if (streamed) return { text: streamed, provider: process.env.GROQ_API_KEY ? 'groq' : 'openai' };
  } catch (err) {
    if (err.name === 'AbortError' || signal?.aborted) throw err;
  }

  const text = await streamTokens(reply, onToken, signal, tokenDelayMs);
  return { text, provider: 'builtin-npc' };
}
