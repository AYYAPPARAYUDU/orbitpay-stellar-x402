# DoraHacks Submission Draft — Stellar Hacks: Full Orbit

- **Hackathon:** Stellar Hacks: Full Orbit (`https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail`)
- **Submission Window:** December 14 – December 30, 2026 *(Draft prepared ahead of Dec 14 opening)*
- **Prize Pool:** $10,000 USD in XLM across top 10 (India-eligible)
- **Project Name:** **OrbitPay — Stellar Testnet x402 AI Escrow & Streaming Budget Studio**
- **Operating Cost:** ₹0 (100% Stellar Testnet Horizon + Friendbot + client-side WebCrypto Ed25519)

---

## 1. One-Line Pitch

A non-custodial **x402 micro-payment guardrail & Stellar Testnet XDR studio** that stops autonomous AI agents from draining wallets by enforcing per-call caps, daily streaming budgets, and allowlists before signing and settling 100-stroop Stellar payments.

---

## 2. Problem Statement

As autonomous AI agents begin paying APIs and compliance/inference peers via HTTP `402 Payment Required` (`x402`) machine quotes, giving an agent an unconstrained hot wallet creates severe financial risk: prompt-injection attacks, infinite retry loops, or spoofed recipient addresses can drain funds in seconds. Existing blockchain demos also rely on heavy SDK bundles, paid RPC keys, or custodial backends that store private keys.

---

## 3. Solution: OrbitPay Studio

OrbitPay pairs **Stellar's ~5-second finality and 100-stroop (`0.00001 XLM`) base fee** with a deterministic **9-check x402 Spending Policy Verifier** and **zero-custody browser cryptography**:

1. **Testnet Keypair & Friendbot Faucet Lab**: Generates ephemeral WebCrypto `Ed25519` keys with pure-JS Stellar `CRC16-XModem` StrKey validation, or connects **Freighter Wallet** (`window.freighterApi`), and funds accounts with 10,000 Testnet XLM via `friendbot.stellar.org`.
2. **x402 Machine-Payable Quote & Guardrail Verifier**: Evaluates every payment quote against per-call caps, daily streaming budgets, destination allowlists, self-pay blocks, quote TTL expiry, `MEMO_TEXT` 28-byte protocol limits, and fee ceilings.
3. **Interactive SVG Ledger Graph**: Real-time visual circuit showing `Agent Payer -> x402 Policy Guardrail -> Stellar Horizon XDR (100 stroops) -> Service Peer`, highlighting exact allow/block states.
4. **Pure-ESM Guarded XDR Signing & Horizon Broadcast**: Only when all 9 checks return `ALLOW` can the studio serialize a `TransactionV1Envelope` XDR, sign it in-browser (WebCrypto or Freighter), and submit it directly to `https://horizon-testnet.stellar.org/transactions`.

---

## 4. Technical Highlights for Judges

- **Zero External Runtime Dependencies:** Pure ESM JavaScript (`src/strkey.mjs`, `src/keypair.mjs`, `src/x402.mjs`, `src/horizon.mjs`) — runs directly in any modern browser and Node 26+.
- **Zero Custody & Strict CSP:** Zero server database, zero stored seeds, strict `Content-Security-Policy` in `vercel.json`.
- **Real Onchain Stellar Testnet Proof:** Every funded faucet request and payment broadcast returns real Testnet `hash`, `ledger`, and `fee_charged` values linked to Stellar Expert Testnet.
- **Automated Verification:** Includes `node --test` suite (`tests/stellar-orbit.test.mjs`) verifying StrKey CRC16-XModem checksums, WebCrypto Ed25519 signatures, BigInt stroops math, guardrail allow/deny logic, XDR envelope binary headers, and Horizon response parsing.

---

## 5. 90-Second Demo Video Script (For DoraHacks Submission)

1. **0:00–0:20 — Zero-Cost Keypair & Friendbot:** Click *Generate Ephemeral Testnet Keypair*, show CRC16 `Valid StrKey` badge, click *Fund 10,000 Testnet XLM via Friendbot*, and show the live Horizon balance (`10,000 XLM`) and onchain transaction hash.
2. **0:20–0:45 — Guardrail Attack Simulation:** Click *Test Block: Over Cap (50 XLM)* and *Test Block: Unlisted Peer*. Point to the SVG Ledger Graph turning red (`DENY`) and the disabled *Build & Sign Guarded XDR* button.
3. **0:45–1:15 — Real x402 Onchain Settlement:** Click *+ Generate & Fund Service Peer*, select *Preset: AI Call (1.25 XLM)*, inspect the `ALLOW (9/9)` SVG flow, click *Build & Sign Guarded XDR*, then click *Submit Real Tx to Testnet Horizon*.
4. **1:15–1:30 — Onchain Proof:** Show the confirmed Testnet transaction `hash`, `ledger`, and `100 stroops (0.00001 XLM)` fee in the live Horizon transactions table and open the Stellar Expert Testnet link.

---

## 6. Published Links & Submission Checklist (Opens Dec 14, 2026)

- **Live Vercel URL:** https://orbitpay-stellar-x402.vercel.app
- **Public GitHub Repo:** https://github.com/AYYAPPARAYUDU/orbitpay-stellar-x402
- **Published YouTube Demo:** https://youtu.be/ernlqIXoiTY

- [x] Deploy static folder to Vercel (`https://orbitpay-stellar-x402.vercel.app`)
- [x] Push public GitHub repo (`https://github.com/AYYAPPARAYUDU/orbitpay-stellar-x402`)
- [x] Upload demo video (`orbitpay-stellar-demo.webm`) cleanly to YouTube (`https://youtu.be/ernlqIXoiTY`)
- [x] Verify all 7/7 tests (`node --test tests/stellar-orbit.test.mjs`) and real Testnet onchain tx (`2a32dc312746b05457310d714271b2d2b343427f4e589c39f738c6d793f37353`)
- [ ] Submit GitHub repo + live Vercel URL + YouTube demo (`https://youtu.be/ernlqIXoiTY`) to DoraHacks between **Dec 14 and Dec 30, 2026**
