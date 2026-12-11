# OrbitPay — Stellar Testnet x402 AI Escrow & Streaming Budget Studio

**OrbitPay** is a zero-custody, zero-dependency, pure-ESM web studio built for **DoraHacks Stellar Hacks: Full Orbit** (`https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail`).

It lets developers, AI agents, and hackathon judges generate ephemeral browser WebCrypto Ed25519 Testnet keypairs, fund them with **10,000 Testnet XLM** via Stellar Friendbot at **₹0 cost**, inspect live Horizon balances & onchain transaction hashes, simulate **x402 machine-payable AI micro-payment quotes**, verify deterministic spending guardrails, visualize payment flow with an **interactive SVG Ledger Graph**, and build/sign/broadcast real **Stellar Testnet TransactionEnvelope XDR** transactions.

---

## Key Features

1. **Testnet Keypair, Freighter Wallet & Friendbot Faucet Lab**
   - Pure-JS Stellar StrKey (`G...` / `S...`) encoder/decoder with **CRC16-XModem** checksum validation (`src/strkey.mjs`).
   - Client-side **WebCrypto Ed25519** ephemeral Testnet keypair generator (`src/keypair.mjs`) — private seeds never leave browser RAM.
   - **Freighter Browser Wallet (`window.freighterApi`)** connect & `signTransaction` support.
   - Live **Stellar Testnet Friendbot** (`https://friendbot.stellar.org/?addr=...`) + **Horizon REST API** (`https://horizon-testnet.stellar.org`) account balance and transaction history (`hash`, `ledger`, `fee_charged`, `successful`, Stellar Expert links).

2. **x402 Agent Micro-Payment & Policy Guardrail Verifier**
   - Canonical machine-payable `x402` JSON quote builder (`src/x402.mjs`) with exact `BigInt` stroops arithmetic (`1 XLM = 10,000,000 stroops`, base fee `100 stroops = 0.00001 XLM`).
   - 9-point deterministic guardrail verifier (`ALLOW` / `DENY`): StrKey CRC16 checksum, non-self-pay check, positive amount, per-call cap, daily streaming budget cap, recipient allowlist, quote TTL expiry, `MEMO_TEXT` `<= 28` UTF-8 bytes, and Horizon fee ceiling.
   - **Interactive SVG Ledger Graph** with clickable nodes (`Agent Payer`, `Policy Guardrail`, `Horizon XDR`, `Service Peer`) and animated flow / block states.

3. **Pure-ESM Guarded Stellar XDR Builder & Live Testnet Submission**
   - Serializes `TransactionV1Envelope` (`ENVELOPE_TYPE_TX = 2`) with `PaymentOp`, computes the SHA-256 `Test SDF Network ; September 2015` transaction hash, signs via WebCrypto `Ed25519` or Freighter, and submits directly to `POST https://horizon-testnet.stellar.org/transactions`.

---

## Project Structure

```text
stellar-orbit-agent/
├── index.html                   # Single-page OrbitPay Studio (inline SVG favicon, Dark/Light mode)
├── styles.css                   # Responsive fintech UI styles & SVG graph animations
├── app.js                       # Browser ES module controller
├── vercel.json                  # Vercel static deployment + strict CSP security headers
├── package.json                 # Node >= 20 ESM test & local static server scripts
├── scripts/
│   └── serve.mjs                # Zero-dependency local HTTP static server
├── src/
│   ├── strkey.mjs               # Stellar StrKey Base32 + CRC16-XModem codec
│   ├── keypair.mjs              # WebCrypto Ed25519 ephemeral Testnet keypair & signer
│   ├── x402.mjs                 # x402 quote builder, policy verifier & pure-ESM XDR builder
│   └── horizon.mjs              # Stellar Testnet Horizon & Friendbot REST client
├── tests/
│   └── stellar-orbit.test.mjs   # Node --test suite (7 unit + non-blocking connectivity tests)
├── README.md
└── DORAHACKS_SUBMISSION.md
```

---

## Quick Start

### 1. Run the Test Suite (Node >= 20)

```bash
npm test
# or directly:
node --test tests/stellar-orbit.test.mjs
```

### 2. Run Locally

```bash
npm start
# Opens at http://127.0.0.1:4173
```

### 3. Deploy to Vercel (Static, Zero Backend Secrets)

```bash
vercel deploy
```

No environment variables or paid API keys are required.
