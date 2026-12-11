import {
  isValidEd25519PublicKey,
  shortenAddress
} from './src/strkey.mjs';
import {
  generateTestnetKeypair,
  signDigestWithCryptoKey
} from './src/keypair.mjs';
import {
  BASE_FEE_STROOPS,
  TESTNET_NETWORK_PASSPHRASE,
  buildSignedPaymentEnvelope,
  buildPaymentTransactionXdr,
  buildX402Quote,
  stroopsToXlm,
  utf8ByteLength,
  verifySpendingPolicy,
  xlmToStroops
} from './src/x402.mjs';
import {
  STELLAR_EXPERT_TESTNET_ACCT,
  fetchTestnetAccount,
  fetchTestnetTransactions,
  fundWithFriendbot,
  submitTestnetTransaction
} from './src/horizon.mjs';

const state = {
  ephemeralKeypair: null,
  peerKeypair: null,
  secretVisible: false,
  freighterConnected: false,
  freighterAddress: '',
  activePublicKey: '',
  accountSnapshot: null,
  lastQuote: null,
  lastPolicyResult: null,
  lastSignedEnvelopeXdr: '',
  selectedGraphNode: 'guard'
};

const els = {
  btnTheme: document.getElementById('btn-theme'),
  btnFreighter: document.getElementById('btn-freighter'),
  freighterStatus: document.getElementById('freighter-status'),
  btnGenKeypair: document.getElementById('btn-gen-keypair'),
  inputPublicKey: document.getElementById('input-public-key'),
  pubkeyValidity: document.getElementById('pubkey-validity'),
  btnCopyPub: document.getElementById('btn-copy-pub'),
  ephemeralSecretBox: document.getElementById('ephemeral-secret-box'),
  secretSeedDisplay: document.getElementById('secret-seed-display'),
  btnToggleSecret: document.getElementById('btn-toggle-secret'),
  btnCopySecret: document.getElementById('btn-copy-secret'),
  btnFundFriendbot: document.getElementById('btn-fund-friendbot'),
  btnFetchHorizon: document.getElementById('btn-fetch-horizon'),
  faucetFeedback: document.getElementById('faucet-feedback'),
  linkAccountExplorer: document.getElementById('link-account-explorer'),
  metricXlmBalance: document.getElementById('metric-xlm-balance'),
  metricSequence: document.getElementById('metric-sequence'),
  metricLedger: document.getElementById('metric-ledger'),
  balancesList: document.getElementById('balances-list'),
  txCountBadge: document.getElementById('tx-count-badge'),
  txTableBody: document.getElementById('tx-table-body'),

  policyPerCall: document.getElementById('policy-per-call'),
  policyDailyCap: document.getElementById('policy-daily-cap'),
  policySpentToday: document.getElementById('policy-spent-today'),
  policyMaxFee: document.getElementById('policy-max-fee'),
  budgetMeterLabel: document.getElementById('budget-meter-label'),
  budgetFill: document.getElementById('budget-fill'),
  quotePayTo: document.getElementById('quote-payto'),
  btnGenPeer: document.getElementById('btn-gen-peer'),
  peerStatusNote: document.getElementById('peer-status-note'),
  quoteAmount: document.getElementById('quote-amount'),
  quoteFee: document.getElementById('quote-fee'),
  quoteAsset: document.getElementById('quote-asset'),
  quoteTtl: document.getElementById('quote-ttl'),
  quoteResource: document.getElementById('quote-resource'),
  quoteMemo: document.getElementById('quote-memo'),
  memoByteCount: document.getElementById('memo-byte-count'),
  policyAllowlist: document.getElementById('policy-allowlist'),
  policyRequireAllowlist: document.getElementById('policy-require-allowlist'),
  policyBlockSelfpay: document.getElementById('policy-block-selfpay'),
  policyDecisionBadge: document.getElementById('policy-decision-badge'),
  policySummaryText: document.getElementById('policy-summary-text'),
  policyChecksList: document.getElementById('policy-checks-list'),
  x402QuoteJson: document.getElementById('x402-quote-json'),
  btnCopyQuote: document.getElementById('btn-copy-quote'),
  btnBuildXdr: document.getElementById('btn-build-xdr'),
  btnSubmitXdr: document.getElementById('btn-submit-xdr'),
  xdrOutputBox: document.getElementById('xdr-output-box'),
  btnCopyXdr: document.getElementById('btn-copy-xdr'),
  xdrTxHash: document.getElementById('xdr-tx-hash'),
  xdrFeeInfo: document.getElementById('xdr-fee-info'),
  xdrBase64Output: document.getElementById('xdr-base64-output'),
  submitFeedback: document.getElementById('submit-feedback'),

  graphVerdictPill: document.getElementById('graph-verdict-pill'),
  svgPayerAddr: document.getElementById('svg-payer-addr'),
  svgPayerBal: document.getElementById('svg-payer-bal'),
  svgGuardRect: document.getElementById('svg-guard-rect'),
  svgGuardStatus: document.getElementById('svg-guard-status'),
  svgGuardScore: document.getElementById('svg-guard-score'),
  svgFeeLabel: document.getElementById('svg-fee-label'),
  svgDestAddr: document.getElementById('svg-dest-addr'),
  svgQuoteAmt: document.getElementById('svg-quote-amt'),
  svgNodeInspector: document.getElementById('svg-node-inspector')
};

function setStatusBox(el, messageHtml, kind = 'ok') {
  el.classList.remove('hidden', 'ok', 'err');
  el.classList.add(kind);
  el.innerHTML = messageHtml;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function copyText(text, btn) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1200);
    }
  } catch {
    // Fallback ignored cleanly
  }
}

// ---------------------------------------------------------------------------
// Theme toggle
// ---------------------------------------------------------------------------
function initTheme() {
  const saved = localStorage.getItem('orbitpay-theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
  updateThemeButtonLabel();
}

function updateThemeButtonLabel() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  els.btnTheme.textContent = current === 'dark' ? 'Light Mode' : 'Dark Mode';
}

els.btnTheme.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('orbitpay-theme', next);
  updateThemeButtonLabel();
});

// ---------------------------------------------------------------------------
// Freighter Browser Wallet Integration (window.freighterApi)
// ---------------------------------------------------------------------------
function getFreighterApi() {
  return globalThis.freighterApi || null;
}

async function detectFreighter() {
  const api = getFreighterApi();
  if (!api) {
    els.freighterStatus.textContent = 'Freighter: Not detected (optional)';
    return;
  }
  try {
    const connectedRes =
      typeof api.isConnected === 'function' ? await api.isConnected() : false;
    const isConnected =
      typeof connectedRes === 'boolean'
        ? connectedRes
        : Boolean(connectedRes?.isConnected);
    els.freighterStatus.textContent = isConnected
      ? 'Freighter: Extension ready'
      : 'Freighter: Installed (locked/disconnected)';
  } catch {
    els.freighterStatus.textContent = 'Freighter: Detected';
  }
}

async function connectFreighterWallet() {
  const api = getFreighterApi();
  if (!api) {
    setStatusBox(
      els.faucetFeedback,
      'Freighter browser extension not detected. Install Freighter (Chrome/Firefox) or use the ephemeral WebCrypto Testnet Keypair generator above.',
      'err'
    );
    return;
  }

  try {
    els.btnFreighter.disabled = true;
    let address = '';

    if (typeof api.requestAccess === 'function') {
      const access = await api.requestAccess();
      address = typeof access === 'string' ? access : access?.address || '';
    }
    if (!address && typeof api.getAddress === 'function') {
      const res = await api.getAddress();
      address = typeof res === 'string' ? res : res?.address || '';
    }
    if (!address && typeof api.getPublicKey === 'function') {
      address = await api.getPublicKey();
    }

    if (!isValidEd25519PublicKey(address)) {
      throw new Error('Freighter did not return a valid Stellar G... address');
    }

    let network = 'TESTNET';
    if (typeof api.getNetwork === 'function') {
      const netRes = await api.getNetwork();
      network = typeof netRes === 'string' ? netRes : netRes?.network || 'TESTNET';
    }

    state.freighterConnected = true;
    state.freighterAddress = address;
    state.ephemeralKeypair = null;
    els.ephemeralSecretBox.classList.add('hidden');
    els.inputPublicKey.value = address;
    els.freighterStatus.textContent = `Freighter: ${shortenAddress(address, 5, 5)} (${network})`;
    els.btnFreighter.textContent = 'Freighter Connected';

    onPublicKeyChanged();
    await refreshHorizonAccountAndTxs();
  } catch (err) {
    setStatusBox(
      els.faucetFeedback,
      `Freighter connection failed: ${escapeHtml(err.message)}`,
      'err'
    );
  } finally {
    els.btnFreighter.disabled = false;
  }
}

els.btnFreighter.addEventListener('click', connectFreighterWallet);

// ---------------------------------------------------------------------------
// Testnet Keypair & Friendbot Faucet Lab
// ---------------------------------------------------------------------------
function renderSecretDisplay() {
  if (!state.ephemeralKeypair) {
    els.ephemeralSecretBox.classList.add('hidden');
    return;
  }
  els.ephemeralSecretBox.classList.remove('hidden');
  els.secretSeedDisplay.textContent = state.secretVisible
    ? state.ephemeralKeypair.secretSeed
    : '••••••••••••••••••••••••••••••••••••••••••••••••••••••••';
  els.btnToggleSecret.textContent = state.secretVisible ? 'Hide' : 'Reveal';
}

function onPublicKeyChanged() {
  const pub = els.inputPublicKey.value.trim();
  state.activePublicKey = pub;
  const valid = isValidEd25519PublicKey(pub);

  els.pubkeyValidity.className = 'badge';
  if (!pub) {
    els.pubkeyValidity.classList.add('badge-neutral');
    els.pubkeyValidity.textContent = 'Waiting';
    els.linkAccountExplorer.classList.add('hidden');
  } else if (valid) {
    els.pubkeyValidity.classList.add('badge-ok');
    els.pubkeyValidity.textContent = 'Valid StrKey (CRC16 OK)';
    els.linkAccountExplorer.href = `${STELLAR_EXPERT_TESTNET_ACCT}/${pub}`;
    els.linkAccountExplorer.classList.remove('hidden');
  } else {
    els.pubkeyValidity.classList.add('badge-bad');
    els.pubkeyValidity.textContent = 'Invalid G... StrKey';
    els.linkAccountExplorer.classList.add('hidden');
  }

  // If user pasted a different key manually, clear ephemeral keypair match check
  if (state.ephemeralKeypair && state.ephemeralKeypair.publicKey !== pub) {
    state.ephemeralKeypair = null;
    renderSecretDisplay();
  }

  evaluateSimulation();
}

els.inputPublicKey.addEventListener('input', onPublicKeyChanged);

els.btnGenKeypair.addEventListener('click', async () => {
  try {
    const kp = await generateTestnetKeypair();
    state.ephemeralKeypair = kp;
    state.secretVisible = false;
    state.freighterConnected = false;
    els.btnFreighter.textContent = 'Connect Freighter';
    els.inputPublicKey.value = kp.publicKey;
    renderSecretDisplay();
    onPublicKeyChanged();
    setStatusBox(
      els.faucetFeedback,
      `Generated ephemeral WebCrypto Ed25519 Testnet keypair <code>${escapeHtml(
        shortenAddress(kp.publicKey)
      )}</code>. Click <strong>Fund 10,000 Testnet XLM via Friendbot</strong> to activate it onchain.`,
      'ok'
    );
  } catch (err) {
    setStatusBox(els.faucetFeedback, escapeHtml(err.message), 'err');
  }
});

els.btnToggleSecret.addEventListener('click', () => {
  state.secretVisible = !state.secretVisible;
  renderSecretDisplay();
});

els.btnCopyPub.addEventListener('click', () =>
  copyText(els.inputPublicKey.value.trim(), els.btnCopyPub)
);

els.btnCopySecret.addEventListener('click', () =>
  copyText(state.ephemeralKeypair?.secretSeed || '', els.btnCopySecret)
);

async function refreshHorizonAccountAndTxs() {
  const pub = els.inputPublicKey.value.trim();
  if (!isValidEd25519PublicKey(pub)) {
    setStatusBox(
      els.faucetFeedback,
      'Enter or generate a valid Stellar Testnet <code>G...</code> public key first.',
      'err'
    );
    return;
  }

  try {
    els.btnFetchHorizon.disabled = true;
    const [acct, txs] = await Promise.all([
      fetchTestnetAccount(pub),
      fetchTestnetTransactions(pub, 8)
    ]);
    state.accountSnapshot = acct;

    if (!acct.exists) {
      els.metricXlmBalance.textContent = 'Unfunded (0)';
      els.metricSequence.textContent = '—';
      els.metricLedger.textContent = '—';
      els.balancesList.innerHTML =
        '<span class="muted small">Account not yet created on Testnet ledger. Click Friendbot to fund 10,000 XLM!</span>';
    } else {
      els.metricXlmBalance.textContent = `${Number(acct.xlmBalance).toLocaleString()} XLM`;
      els.metricSequence.textContent = acct.sequence;
      els.metricLedger.textContent = String(acct.lastModifiedLedger);
      els.balancesList.innerHTML = acct.balances
        .map(
          (b) =>
            `<span class="balance-chip">${escapeHtml(b.balance)} ${escapeHtml(
              b.assetCode
            )}</span>`
        )
        .join('');
    }

    renderTransactionsTable(txs);
    evaluateSimulation();
  } catch (err) {
    setStatusBox(
      els.faucetFeedback,
      `Horizon lookup error: ${escapeHtml(err.message)}`,
      'err'
    );
  } finally {
    els.btnFetchHorizon.disabled = false;
  }
}

function renderTransactionsTable(txs) {
  els.txCountBadge.textContent = `${txs.length} record${txs.length === 1 ? '' : 's'}`;
  if (!txs.length) {
    els.txTableBody.innerHTML =
      '<tr><td colspan="7" class="muted center">No onchain transactions found on Horizon Testnet for this account.</td></tr>';
    return;
  }

  els.txTableBody.innerHTML = txs
    .map((tx) => {
      const statusBadge = tx.successful
        ? '<span class="badge badge-ok">SUCCESS</span>'
        : '<span class="badge badge-bad">FAILED</span>';
      const shortHash = shortenAddress(tx.hash, 8, 8);
      return `<tr>
        <td><a class="text-link" href="${escapeHtml(
          tx.explorerUrl
        )}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml(
        shortHash
      )}</code> ↗</a></td>
        <td><code>${tx.ledger}</code></td>
        <td><code>${tx.feeChargedStroops} stroops</code> (${escapeHtml(
        tx.feeChargedXlm
      )} XLM)</td>
        <td>${tx.operationCount}</td>
        <td><code>${escapeHtml(tx.memo || '—')}</code></td>
        <td>${statusBadge}</td>
        <td>${escapeHtml(tx.createdAt)}</td>
      </tr>`;
    })
    .join('');
}

els.btnFetchHorizon.addEventListener('click', refreshHorizonAccountAndTxs);

els.btnFundFriendbot.addEventListener('click', async () => {
  const pub = els.inputPublicKey.value.trim();
  if (!isValidEd25519PublicKey(pub)) {
    setStatusBox(
      els.faucetFeedback,
      'Please generate or paste a valid Stellar <code>G...</code> address before calling Friendbot.',
      'err'
    );
    return;
  }

  try {
    els.btnFundFriendbot.disabled = true;
    els.btnFundFriendbot.textContent = 'Funding via Friendbot...';
    const res = await fundWithFriendbot(pub);
    const ledgerLabel = res.ledger ? `Ledger <code>${res.ledger}</code>` : 'Confirmed';
    setStatusBox(
      els.faucetFeedback,
      `Funded <strong>10,000 Testnet XLM</strong>! ${ledgerLabel} • Hash <a class="text-link" href="${escapeHtml(
        res.explorerUrl
      )}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml(
        shortenAddress(res.hash, 8, 8)
      )}</code> ↗</a>`,
      'ok'
    );
    await refreshHorizonAccountAndTxs();
  } catch (err) {
    setStatusBox(els.faucetFeedback, escapeHtml(err.message), 'err');
  } finally {
    els.btnFundFriendbot.disabled = false;
    els.btnFundFriendbot.textContent = 'Fund 10,000 Testnet XLM via Friendbot';
  }
});

// ---------------------------------------------------------------------------
// x402 Simulator, Guardrails, Interactive SVG Graph & Guarded XDR Builder
// ---------------------------------------------------------------------------
async function createAndFundPeer() {
  try {
    els.btnGenPeer.disabled = true;
    els.btnGenPeer.textContent = 'Creating & Funding Peer...';
    const peer = await generateTestnetKeypair();
    state.peerKeypair = peer;
    els.quotePayTo.value = peer.publicKey;

    // Add to allowlist if not already present
    const lines = els.policyAllowlist.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.includes(peer.publicKey)) {
      lines.unshift(peer.publicKey);
      els.policyAllowlist.value = lines.join('\n');
    }

    // Fund peer via Friendbot so real Payment XDR submissions succeed on Testnet
    const funded = await fundWithFriendbot(peer.publicKey);
    const peerLedger = funded.ledger ? `Ledger <code>${funded.ledger}</code>` : 'Funded';
    els.peerStatusNote.innerHTML = `Service Peer funded on Testnet (${peerLedger}, <a class="text-link" href="${escapeHtml(
      funded.explorerUrl
    )}" target="_blank" rel="noopener noreferrer">Tx ↗</a>) &amp; added to allowlist.`;
    evaluateSimulation();
  } catch (err) {
    els.peerStatusNote.textContent = `Peer generated (${shortenAddress(
      state.peerKeypair?.publicKey || ''
    )}), Friendbot skipped/errored: ${err.message}`;
    evaluateSimulation();
  } finally {
    els.btnGenPeer.disabled = false;
    els.btnGenPeer.textContent = '+ Generate & Fund Service Peer';
  }
}

els.btnGenPeer.addEventListener('click', createAndFundPeer);

function readPolicyFromInputs() {
  const allowlist = els.policyAllowlist.value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return {
    maxPerCallXlm: els.policyPerCall.value || '5',
    dailyBudgetXlm: els.policyDailyCap.value || '25',
    maxFeeStroops: Number(els.policyMaxFee.value || 1000),
    allowlist,
    requireAllowlist: els.policyRequireAllowlist.checked,
    blockSelfPay: els.policyBlockSelfpay.checked
  };
}

function updateBudgetMeter(spentXlm, dailyCapXlm) {
  const spent = Math.max(0, Number(spentXlm) || 0);
  const cap = Math.max(0.0000001, Number(dailyCapXlm) || 25);
  const pct = Math.min(100, (spent / cap) * 100);
  els.budgetMeterLabel.textContent = `${spent} / ${cap} XLM (${pct.toFixed(0)}%)`;
  els.budgetFill.style.width = `${pct}%`;
}

function updateSvgGraph(quote, policyResult) {
  const allowed = policyResult?.allowed === true;
  els.svgPayerAddr.textContent = quote.payer
    ? shortenAddress(quote.payer, 5, 4)
    : 'Unbound';
  els.svgPayerBal.textContent = state.accountSnapshot?.exists
    ? `Bal: ${Number(state.accountSnapshot.xlmBalance).toFixed(2)} XLM`
    : 'Bal: —';

  els.svgGuardStatus.textContent = allowed ? 'ALLOW' : 'DENY';
  els.svgGuardScore.textContent = `${policyResult.passedCount}/${policyResult.totalCount} checks`;

  els.svgFeeLabel.textContent = `${quote.maxFeeStroops} stroops fee`;
  els.svgDestAddr.textContent = quote.payTo
    ? shortenAddress(quote.payTo, 5, 4)
    : 'Not set';
  els.svgQuoteAmt.textContent = `${quote.amountXlm} ${quote.asset.code}`;

  const guardNode = document.querySelector('[data-node="guard"]');
  if (guardNode) {
    guardNode.classList.toggle('guard-allow', allowed);
    guardNode.classList.toggle('guard-deny', !allowed);
  }

  for (const edgeId of ['edge-1', 'edge-2', 'edge-3']) {
    const edge = document.getElementById(edgeId);
    if (edge) edge.classList.toggle('denied', !allowed);
  }

  els.graphVerdictPill.className = `badge ${allowed ? 'badge-ok' : 'badge-bad'}`;
  els.graphVerdictPill.textContent = allowed
    ? 'Flow Verified (ALLOW)'
    : 'Flow Halted (DENY)';

  renderSvgInspector(state.selectedGraphNode);
}

function renderSvgInspector(nodeName) {
  state.selectedGraphNode = nodeName;
  document.querySelectorAll('.svg-node').forEach((n) => {
    n.classList.toggle('active', n.dataset.node === nodeName);
  });

  const q = state.lastQuote;
  const p = state.lastPolicyResult;
  if (!q || !p) return;

  if (nodeName === 'payer') {
    els.svgNodeInspector.innerHTML = `<strong>Agent Payer Node:</strong> <code>${escapeHtml(
      q.payer || 'No G... bound yet'
    )}</code> • Signing mode: ${
      state.ephemeralKeypair
        ? 'Ephemeral WebCrypto Ed25519'
        : state.freighterConnected
          ? 'Freighter Wallet'
          : 'Read-only Inspector'
    }`;
  } else if (nodeName === 'guard') {
    els.svgNodeInspector.innerHTML = `<strong>x402 Policy Guardrail:</strong> ${escapeHtml(
      p.summary
    )} Remaining daily budget after call: <code>${escapeHtml(
      p.remainingDailyXlm
    )} XLM</code>.`;
  } else if (nodeName === 'horizon') {
    els.svgNodeInspector.innerHTML = `<strong>Stellar Testnet Horizon:</strong> Passphrase <code>${escapeHtml(
      TESTNET_NETWORK_PASSPHRASE
    )}</code> • Fee <code>${q.maxFeeStroops} stroops</code> (${escapeHtml(
      q.maxFeeXlm
    )} XLM).`;
  } else if (nodeName === 'recipient') {
    els.svgNodeInspector.innerHTML = `<strong>Service Peer Node:</strong> <code>${escapeHtml(
      q.payTo || 'Not configured'
    )}</code> • Resource: <code>${escapeHtml(q.resource)}</code> • Memo: <code>${escapeHtml(
      q.memo
    )}</code>.`;
  }
}

document.querySelectorAll('.svg-node').forEach((nodeEl) => {
  nodeEl.addEventListener('click', () => renderSvgInspector(nodeEl.dataset.node));
  nodeEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      renderSvgInspector(nodeEl.dataset.node);
    }
  });
});

function evaluateSimulation() {
  const memoStr = els.quoteMemo.value || '';
  els.memoByteCount.textContent = String(utf8ByteLength(memoStr));

  updateBudgetMeter(els.policySpentToday.value, els.policyDailyCap.value);

  try {
    const quote = buildX402Quote({
      resource: els.quoteResource.value.trim() || '/api/v1/ai-inference',
      assetCode: els.quoteAsset.value.trim() || 'XLM',
      amountXlm: els.quoteAmount.value || '0',
      maxFeeStroops: Number(els.quoteFee.value || BASE_FEE_STROOPS),
      payTo: els.quotePayTo.value.trim(),
      payer: els.inputPublicKey.value.trim(),
      memo: memoStr,
      ttlSeconds: Number(els.quoteTtl.value || 300)
    });

    const policy = readPolicyFromInputs();
    const spentTodayStroops = xlmToStroops(els.policySpentToday.value || '0');
    const result = verifySpendingPolicy(quote, policy, {
      spentTodayStroops: spentTodayStroops.toString()
    });

    state.lastQuote = quote;
    state.lastPolicyResult = result;

    els.x402QuoteJson.textContent = JSON.stringify(quote, null, 2);
    els.policyDecisionBadge.className = `badge ${
      result.allowed ? 'badge-ok' : 'badge-bad'
    }`;
    els.policyDecisionBadge.textContent = result.decision;
    els.policySummaryText.textContent = result.summary;

    els.policyChecksList.innerHTML = result.checks
      .map(
        (chk) => `<li class="check-item ${chk.passed ? '' : 'fail'}">
          <div>
            <strong>${escapeHtml(chk.label)}</strong>
            <div class="muted">${escapeHtml(chk.detail)}</div>
          </div>
          <span class="badge ${chk.passed ? 'badge-ok' : 'badge-bad'}">${
          chk.passed ? 'PASS' : 'BLOCK'
        }</span>
        </li>`
      )
      .join('');

    els.btnBuildXdr.disabled = !result.allowed;
    updateSvgGraph(quote, result);
  } catch (err) {
    els.policyDecisionBadge.className = 'badge badge-bad';
    els.policyDecisionBadge.textContent = 'INVALID';
    els.policySummaryText.textContent = err.message;
    els.btnBuildXdr.disabled = true;
  }
}

[
  els.policyPerCall,
  els.policyDailyCap,
  els.policySpentToday,
  els.policyMaxFee,
  els.quotePayTo,
  els.quoteAmount,
  els.quoteFee,
  els.quoteAsset,
  els.quoteTtl,
  els.quoteResource,
  els.quoteMemo,
  els.policyAllowlist,
  els.policyRequireAllowlist,
  els.policyBlockSelfpay
].forEach((el) => el.addEventListener('input', evaluateSimulation));

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.preset;
    if (preset === 'inference') {
      els.quoteResource.value = '/api/v1/ai-inference';
      els.quoteAmount.value = '1.25';
      els.quoteMemo.value = 'x402:orbit-call';
      els.policyRequireAllowlist.checked = true;
      if (state.peerKeypair?.publicKey) {
        els.quotePayTo.value = state.peerKeypair.publicKey;
      }
    } else if (preset === 'kyc') {
      els.quoteResource.value = '/api/v1/compliance-kyc';
      els.quoteAmount.value = '2.5';
      els.quoteMemo.value = 'x402:kyc-verify';
      els.policyRequireAllowlist.checked = true;
      if (state.peerKeypair?.publicKey) {
        els.quotePayTo.value = state.peerKeypair.publicKey;
      }
    } else if (preset === 'overcap') {
      els.quoteResource.value = '/api/v1/rogue-drain';
      els.quoteAmount.value = '50';
      els.quoteMemo.value = 'x402:rogue-burst';
    } else if (preset === 'unlisted') {
      els.quoteResource.value = '/api/v1/unknown-vendor';
      els.quoteAmount.value = '1.0';
      els.quotePayTo.value =
        'GBBM6BKZPEHWYO3E3YKREDPQXMS4VK35YLNU7NFBRI26RAN7GI5POFBB';
      els.quoteMemo.value = 'x402:unlisted';
      els.policyRequireAllowlist.checked = true;
    }
    evaluateSimulation();
  });
});

els.btnCopyQuote.addEventListener('click', () =>
  copyText(els.x402QuoteJson.textContent, els.btnCopyQuote)
);

els.btnCopyXdr.addEventListener('click', () =>
  copyText(els.xdrBase64Output.textContent, els.btnCopyXdr)
);

els.btnBuildXdr.addEventListener('click', async () => {
  if (!state.lastQuote || !state.lastPolicyResult?.allowed) {
    setStatusBox(
      els.submitFeedback,
      'Cannot build XDR while x402 policy guardrails are in DENY state.',
      'err'
    );
    return;
  }

  const payer = els.inputPublicKey.value.trim();
  if (!isValidEd25519PublicKey(payer)) {
    setStatusBox(
      els.submitFeedback,
      'Generate an ephemeral Testnet keypair or connect Freighter first.',
      'err'
    );
    return;
  }

  try {
    els.btnBuildXdr.disabled = true;
    els.submitFeedback.classList.add('hidden');

    // Fetch live sequence if available so real Testnet broadcast succeeds
    let nextSeq = '1';
    try {
      const acct = await fetchTestnetAccount(payer);
      state.accountSnapshot = acct;
      if (acct.exists) nextSeq = acct.nextSequence;
    } catch {
      nextSeq = state.accountSnapshot?.nextSequence || '1';
    }

    const q = state.lastQuote;
    let signedEnvelopeXdr = '';
    let txHashHex = '';

    if (state.ephemeralKeypair && state.ephemeralKeypair.publicKey === payer) {
      const signed = await buildSignedPaymentEnvelope({
        sourcePublicKey: payer,
        destinationPublicKey: q.payTo,
        sequenceNumber: nextSeq,
        amountStroops: q.amountStroops,
        feeStroops: q.maxFeeStroops,
        memoText: q.memo,
        assetCode: q.asset.code,
        assetIssuer: q.asset.issuer,
        signDigest: (digest) =>
          signDigestWithCryptoKey(
            state.ephemeralKeypair.cryptoKeyPair.privateKey,
            digest
          )
      });
      signedEnvelopeXdr = signed.signedEnvelopeBase64;
      txHashHex = signed.txHashHex;
    } else if (state.freighterConnected && getFreighterApi()?.signTransaction) {
      const built = await buildPaymentTransactionXdr({
        sourcePublicKey: payer,
        destinationPublicKey: q.payTo,
        sequenceNumber: nextSeq,
        amountStroops: q.amountStroops,
        feeStroops: q.maxFeeStroops,
        memoText: q.memo,
        assetCode: q.asset.code,
        assetIssuer: q.asset.issuer
      });
      const res = await getFreighterApi().signTransaction(
        built.unsignedEnvelopeBase64,
        { networkPassphrase: TESTNET_NETWORK_PASSPHRASE }
      );
      signedEnvelopeXdr =
        typeof res === 'string' ? res : res?.signedTxXdr || '';
      txHashHex = built.txHashHex;
    } else {
      const unsigned = await buildPaymentTransactionXdr({
        sourcePublicKey: payer,
        destinationPublicKey: q.payTo,
        sequenceNumber: nextSeq,
        amountStroops: q.amountStroops,
        feeStroops: q.maxFeeStroops,
        memoText: q.memo,
        assetCode: q.asset.code,
        assetIssuer: q.asset.issuer
      });
      signedEnvelopeXdr = unsigned.unsignedEnvelopeBase64;
      txHashHex = unsigned.txHashHex;
      setStatusBox(
        els.submitFeedback,
        'Built unsigned XDR envelope (read-only inspected address). Generate an ephemeral Testnet keypair or connect Freighter to sign & broadcast.',
        'ok'
      );
    }

    state.lastSignedEnvelopeXdr = signedEnvelopeXdr;
    els.xdrTxHash.textContent = txHashHex;
    els.xdrFeeInfo.textContent = `${q.maxFeeStroops} stroops (${stroopsToXlm(
      q.maxFeeStroops
    )} XLM)`;
    els.xdrBase64Output.textContent = signedEnvelopeXdr;
    els.xdrOutputBox.classList.remove('hidden');

    const canBroadcast =
      Boolean(signedEnvelopeXdr) &&
      ((state.ephemeralKeypair && state.ephemeralKeypair.publicKey === payer) ||
        state.freighterConnected);
    els.btnSubmitXdr.disabled = !canBroadcast;
  } catch (err) {
    setStatusBox(els.submitFeedback, escapeHtml(err.message), 'err');
  } finally {
    els.btnBuildXdr.disabled = !state.lastPolicyResult?.allowed;
  }
});

els.btnSubmitXdr.addEventListener('click', async () => {
  if (!state.lastSignedEnvelopeXdr) return;
  try {
    els.btnSubmitXdr.disabled = true;
    els.btnSubmitXdr.textContent = 'Submitting to Horizon Testnet...';
    const res = await submitTestnetTransaction(state.lastSignedEnvelopeXdr);
    setStatusBox(
      els.submitFeedback,
      `Onchain Testnet Payment Confirmed! Ledger <code>${res.ledger}</code> • Fee <code>${res.feeChargedStroops} stroops</code> • Hash <a class="text-link" href="${escapeHtml(
        res.explorerUrl
      )}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml(
        shortenAddress(res.hash, 8, 8)
      )}</code> ↗</a>`,
      'ok'
    );

    // Update simulated daily spend meter
    const newSpent =
      Number(els.policySpentToday.value || 0) +
      Number(state.lastQuote?.amountXlm || 0);
    els.policySpentToday.value = Number(newSpent.toFixed(7)).toString();
    await refreshHorizonAccountAndTxs();
  } catch (err) {
    setStatusBox(
      els.submitFeedback,
      `${escapeHtml(
        err.message
      )} — Make sure both Payer and Service Peer are funded on Testnet via Friendbot.`,
      'err'
    );
  } finally {
    els.btnSubmitXdr.disabled = false;
    els.btnSubmitXdr.textContent = 'Submit Real Tx to Testnet Horizon';
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  initTheme();
  await detectFreighter();

  // Initialize a fresh ephemeral demo keypair + a sample Testnet recipient so UI is immediately interactive
  try {
    const [demoPayer, demoPeer] = await Promise.all([
      generateTestnetKeypair(),
      generateTestnetKeypair()
    ]);
    state.ephemeralKeypair = demoPayer;
    state.peerKeypair = demoPeer;
    els.inputPublicKey.value = demoPayer.publicKey;
    els.quotePayTo.value = demoPeer.publicKey;
    els.policyAllowlist.value = demoPeer.publicKey;
    renderSecretDisplay();
    onPublicKeyChanged();
  } catch {
    evaluateSimulation();
  }
}

boot();
