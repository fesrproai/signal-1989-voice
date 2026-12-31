# Signal 1989 — Interactive Andes Radio Station Survival NPC

Built for the **Twilio Voice AI Hackathon (Track 2: The Voice-First NPC)**.

It is July 1989. A whiteout storm has cut power to **Estación Cóndor** (4,100 m, Chilean Andes). When you dial in, you reach **Matías Vega**, the lone radio operator inside a freezing cabin with **38% battery** left. Using **voice** (English or Spanish) and your **phone keypad (`DTMF`)**, you must help him:

1. **Tune radio frequencies** (enter 3 digits on the keypad, e.g. `148` and `404`) to recover the two halves of the emergency beacon override code (`19` + `89` = `1989`).
2. **Reroute power** (`beacon`, `radio`, `heater`, or `balanced`) via voice to keep Matías alive and power the transmitter.
3. **Interrupt him (`barge-in`)** at any time — Matías reacts in-character to being cut off over a crackling radio link.
4. **Unlock the emergency beacon** by keying the 4-digit override code (`1989`) on your keypad!

## Quick Start (Local, $0 / Zero Keys)

```bash
npm install
npm start
# Open http://localhost:3002
```

## Run Automated Tests

```bash
npm test
```

## Deploy Free on Render & Connect Twilio

1. Push this repo to GitHub and deploy via **Render → New → Blueprint** (`render.yaml`, `plan: free`).
2. In your Twilio Console, point your Voice number's webhook (`HTTP POST`) to `https://YOUR-DOMAIN/twiml`.
3. Call the number — `<ConversationRelay>` handles streaming STT/TTS, barge-in interrupts, and DTMF keypad tones in real time.

## License

MIT
