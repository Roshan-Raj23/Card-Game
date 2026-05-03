/* Call Bridge / Kachuful scorekeeper.
   Game = sequence of MATCHES. Each match has N rounds. Each round is 13 hands. */

const STORAGE_KEY = "callbridge_state_v4";
const HANDS_PER_ROUND = 13;

let state = null;

/* ---------- scoring ---------- */

function scoreFor(bid, handsWon) {
  if (handsWon === bid) return bid;
  if (handsWon  >  bid) return bid + 0.1 * (handsWon - bid);
  return -bid;
}

function fmt(n) { return Number(n.toFixed(1)); }
function fmtSigned(n) {
  const v = fmt(n);
  return v > 0 ? "+" + v : String(v);
}
function scoreClass(n) {
  if (n > 0) return "score-good";
  if (n < 0) return "score-bad";
  return "";
}

/* ---------- DOM helpers ---------- */

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

function el(tag, opts, ...children) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined) node.textContent = opts.text;
    if (opts.attrs) for (const k of Object.keys(opts.attrs)) node.setAttribute(k, opts.attrs[k]);
    if (opts.dataset) for (const k of Object.keys(opts.dataset)) node.dataset[k] = opts.dataset[k];
  }
  for (const c of children) {
    if (c == null) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

/* ---------- persistence ---------- */

function saveState() {
  if (!state) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function clearStoredState() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
}

/* ---------- screen routing ---------- */

function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

/* ---------- size picking ---------- */

function readSize(radioName, customInputId) {
  const choice = document.querySelector(`input[name="${radioName}"]:checked`).value;
  if (choice !== "custom") {
    const n = parseInt(choice, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const raw = document.getElementById(customInputId).value.trim();
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/* ---------- listeners ---------- */

function setupListeners() {
  document.querySelectorAll('input[name="mode"]').forEach(r => {
    r.addEventListener("change", () => {
      const teams = document.querySelector('input[name="mode"]:checked').value === "teams";
      document.getElementById("team-config").classList.toggle("hidden", !teams);
    });
  });
  document.querySelectorAll('input[name="match-size"]').forEach(r => {
    r.addEventListener("change", () => {
      const isCustom = document.querySelector('input[name="match-size"]:checked').value === "custom";
      document.getElementById("customSize").disabled = !isCustom;
    });
  });
  document.getElementById("startBtn").addEventListener("click", startGame);

  document.getElementById("lockBidsBtn").addEventListener("click", lockBids);
  document.getElementById("submitRoundBtn").addEventListener("click", submitRound);
  document.getElementById("backToBidsBtn").addEventListener("click", backToBids);
  document.getElementById("editPrevBtn").addEventListener("click", editPrevious);
  document.getElementById("newGameBtn").addEventListener("click", confirmNewGame);

  document.querySelectorAll('input[name="next-size"]').forEach(r => {
    r.addEventListener("change", () => {
      const isCustom = document.querySelector('input[name="next-size"]:checked').value === "custom";
      document.getElementById("nextCustomSize").disabled = !isCustom;
    });
  });
  document.getElementById("addMatchBtn").addEventListener("click", addMatch);
  document.getElementById("endGameBtn").addEventListener("click", endGame);

  document.getElementById("newGameBtn2").addEventListener("click", resetToSetup);
}

/* ---------- start a fresh game ---------- */

function startGame() {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const matchSize = readSize("match-size", "customSize");
  if (matchSize === null) {
    alert("Pick a number of rounds for the first match.");
    return;
  }

  const entities = (mode === "singles")
    ? [1, 2, 3, 4].map(i => ({
        id: "p" + i,
        name: document.getElementById("p" + i).value.trim() || ("Player " + i),
      }))
    : [
        { id: "tA", name: document.getElementById("teamA").value.trim() || "Team A" },
        { id: "tB", name: document.getElementById("teamB").value.trim() || "Team B" },
      ];

  state = {
    mode,
    entities,
    matches: [{ size: matchSize }],
    rounds: makeRounds(matchSize, 0),
    currentRound: 0,
    phase: "bidding",
  };

  saveState();
  showScreen("play-screen");
  renderPlay();
}

function makeRounds(size, matchIdx) {
  const arr = [];
  for (let i = 0; i < size; i++) {
    arr.push({ matchIdx, bids: {}, hands: {}, scores: {}, submitted: false });
  }
  return arr;
}

/* ---------- bid / hands input bounds ---------- */
/* Each round always has 13 hands → bids and hands range 0–13 for everyone. */

function bidPlaceholder() { return "0–13"; }
function bidMax() { return HANDS_PER_ROUND; }
function handsPlaceholder() { return "0–13"; }
function handsMax() { return HANDS_PER_ROUND; }

/* ---------- play screen ---------- */

function currentMatchIdx() { return state.rounds[state.currentRound].matchIdx; }

function localRoundIndex() {
  // 1-based index of currentRound within its match
  let count = 0;
  const mIdx = currentMatchIdx();
  for (let i = 0; i <= state.currentRound; i++) {
    if (state.rounds[i].matchIdx === mIdx) count += 1;
  }
  return count;
}

function matchSize(matchIdx) { return state.matches[matchIdx].size; }

function renderPlay() {
  if (state.phase === "matchEnd") {
    renderMatchEnd();
    return;
  }

  document.getElementById("entry-card").classList.remove("hidden");
  document.getElementById("match-end-card").classList.add("hidden");

  const mIdx = currentMatchIdx();
  document.getElementById("roundTitle").textContent =
    `Match ${mIdx + 1} · Round ${localRoundIndex()} of ${matchSize(mIdx)}`;
  document.getElementById("roundSize").textContent = `${HANDS_PER_ROUND} hands per round`;

  renderEntryGrid();
  renderScoreboard();

  const lockBtn = document.getElementById("lockBidsBtn");
  const submitBtn = document.getElementById("submitRoundBtn");
  const backBtn = document.getElementById("backToBidsBtn");
  const phaseTitle = document.getElementById("phaseTitle");
  const phaseHint = document.getElementById("phaseHint");

  if (state.phase === "bidding") {
    phaseTitle.textContent = "Bids";
    phaseHint.textContent = state.mode === "teams"
      ? "Enter each team's combined bid for this round (0–13)."
      : "Enter each player's bid for this round (0–13).";
    lockBtn.classList.remove("hidden");
    submitBtn.classList.add("hidden");
    backBtn.classList.add("hidden");
  } else {
    phaseTitle.textContent = "Hands won";
    phaseHint.textContent = state.mode === "teams"
      ? "Enter how many hands each team won this round (0–13)."
      : "Enter how many hands each player won this round (0–13).";
    lockBtn.classList.add("hidden");
    submitBtn.classList.remove("hidden");
    backBtn.classList.remove("hidden");
  }

  const anySubmitted = state.rounds.some(rd => rd.submitted);
  document.getElementById("editPrevBtn").classList.toggle("hidden", !anySubmitted);
}

/* ---------- diff ---------- */

function diffFor(entityId) {
  const own = runningTotal(entityId);
  const others = state.entities.filter(e => e.id !== entityId).map(e => runningTotal(e.id));
  if (others.length === 0) return 0;
  return own - Math.max(...others);
}

function makeDiffNode(entityId) {
  const node = el("div", { className: "diff" });
  const allEqual = state.entities.every(e => runningTotal(e.id) === runningTotal(entityId));
  if (allEqual) {
    node.textContent = "Diff: tied";
    return node;
  }
  const d = diffFor(entityId);
  if (d >= 0) {
    node.textContent = `Diff: ${fmtSigned(d)} (leading)`;
    node.classList.add("score-good");
  } else {
    node.textContent = `Diff: ${fmtSigned(d)}`;
    node.classList.add("score-bad");
  }
  return node;
}

/* ---------- entry grid ---------- */

function renderEntryGrid() {
  const grid = document.getElementById("entryGrid");
  clear(grid);
  const r = state.rounds[state.currentRound];

  for (const ent of state.entities) {
    const card = el("div", { className: "entity-card" });
    card.appendChild(el("div", { className: "name", text: ent.name }));
    card.appendChild(el("div", { className: "total", text: `Total: ${fmt(runningTotal(ent.id))}` }));
    card.appendChild(makeDiffNode(ent.id));

    if (state.phase === "bidding") {
      const input = el("input", {
        attrs: { type: "number", min: 0, max: bidMax(), placeholder: bidPlaceholder() },
        dataset: { kind: "bid", entity: ent.id },
      });
      if (r.bids[ent.id] !== undefined) input.value = r.bids[ent.id];
      card.appendChild(input);
    } else {
      card.appendChild(el("div", { className: "locked-bid", text: `Bid: ${r.bids[ent.id]}` }));
      const input = el("input", {
        attrs: { type: "number", min: 0, max: handsMax(), placeholder: handsPlaceholder() },
        dataset: { kind: "hands", entity: ent.id },
      });
      if (r.hands[ent.id] !== undefined) input.value = r.hands[ent.id];
      card.appendChild(input);
    }

    grid.appendChild(card);
  }
}

/* ---------- read inputs ---------- */

function readEntryInputs(kind) {
  const inputs = document.querySelectorAll(`#entryGrid input[data-kind="${kind}"]`);
  const out = {};
  for (const node of inputs) {
    const v = node.value.trim();
    if (v === "") return null;
    const n = parseInt(v, 10);
    if (!Number.isFinite(n) || n < 0) return null;
    out[node.dataset.entity] = n;
  }
  return out;
}

/* ---------- bid / submit / edit ---------- */

function lockBids() {
  const bids = readEntryInputs("bid");
  if (!bids) {
    alert("Enter a bid for every player/team (whole number ≥ 0).");
    return;
  }
  state.rounds[state.currentRound].bids = bids;
  state.phase = "result";
  saveState();
  renderPlay();
}

function backToBids() {
  state.phase = "bidding";
  saveState();
  renderPlay();
}

function submitRound() {
  const hands = readEntryInputs("hands");
  if (!hands) {
    alert("Enter hands won for every player/team (whole number ≥ 0).");
    return;
  }
  const r = state.rounds[state.currentRound];
  r.hands = hands;
  r.scores = {};
  for (const ent of state.entities) {
    r.scores[ent.id] = scoreFor(r.bids[ent.id], r.hands[ent.id]);
  }
  r.submitted = true;

  // Is this the last round of the current match?
  const mIdx = currentMatchIdx();
  const lastInMatch = !state.rounds.some((rd, i) => i > state.currentRound && rd.matchIdx === mIdx);

  if (lastInMatch) {
    state.phase = "matchEnd";
  } else {
    state.currentRound += 1;
    state.phase = "bidding";
  }
  saveState();
  renderPlay();
}

function editPrevious() {
  let idx = -1;
  for (let i = state.rounds.length - 1; i >= 0; i--) {
    if (state.rounds[i].submitted) { idx = i; break; }
  }
  if (idx === -1) return;

  state.rounds[idx].submitted = false;
  state.currentRound = idx;
  state.phase = "result";
  saveState();
  showScreen("play-screen");
  renderPlay();
}

/* ---------- match-end panel ---------- */

function renderMatchEnd() {
  document.getElementById("entry-card").classList.add("hidden");
  document.getElementById("match-end-card").classList.remove("hidden");
  document.getElementById("roundTitle").textContent =
    `Match ${currentMatchIdx() + 1} complete`;
  document.getElementById("roundSize").textContent =
    "Add another match (more rounds) or end the game.";

  const live = document.getElementById("standingsLive");
  clear(live);
  const sorted = [...state.entities].sort((a, b) => runningTotal(b.id) - runningTotal(a.id));
  for (const ent of sorted) {
    const card = el("div", { className: "entity-card" });
    card.appendChild(el("div", { className: "name", text: ent.name }));
    const t = fmt(runningTotal(ent.id));
    card.appendChild(el("div", { className: "total " + scoreClass(t), text: `Total: ${t}` }));
    card.appendChild(makeDiffNode(ent.id));
    live.appendChild(card);
  }

  renderScoreboard();
  document.getElementById("editPrevBtn").classList.add("hidden");
}

function addMatch() {
  const size = readSize("next-size", "nextCustomSize");
  if (size === null) {
    alert("Pick a number of rounds for the next match.");
    return;
  }
  const newMatchIdx = state.matches.length;
  state.matches.push({ size });
  for (const round of makeRounds(size, newMatchIdx)) {
    state.rounds.push(round);
  }
  state.currentRound = state.rounds.findIndex(r => r.matchIdx === newMatchIdx);
  state.phase = "bidding";
  saveState();
  renderPlay();
}

function endGame() {
  state.phase = "summary";
  saveState();
  showScreen("summary-screen");
  renderSummary();
}

/* ---------- new game / reset ---------- */

function confirmNewGame() {
  if (confirm("Abandon this game and start a new one?")) {
    resetToSetup();
  }
}

function resetToSetup() {
  state = null;
  clearStoredState();
  showScreen("setup-screen");
}

/* ---------- scoreboard ---------- */

function runningTotal(entityId) {
  let t = 0;
  for (const r of state.rounds) {
    if (r.submitted && r.scores[entityId] !== undefined) t += r.scores[entityId];
  }
  return t;
}

function renderScoreboard() { buildTable(document.getElementById("scoreboard")); }

function renderSummary() {
  const totals = state.entities.map(e => ({
    name: e.name,
    score: fmt(runningTotal(e.id)),
  })).sort((a, b) => b.score - a.score);

  const ol = document.getElementById("standings");
  clear(ol);
  for (const t of totals) {
    const li = el("li");
    li.appendChild(document.createTextNode(t.name + " "));
    li.appendChild(el("span", { className: "score " + scoreClass(t.score), text: String(t.score) }));
    ol.appendChild(li);
  }

  buildTable(document.getElementById("finalBoard"));
}

function buildTable(tbl) {
  const thead = tbl.querySelector("thead");
  const tbody = tbl.querySelector("tbody");
  const tfoot = tbl.querySelector("tfoot");

  // header
  clear(thead);
  const headerRow = el("tr");
  headerRow.appendChild(el("th", { className: "row-label", text: "Round" }));
  for (const ent of state.entities) headerRow.appendChild(el("th", { text: ent.name }));
  thead.appendChild(headerRow);

  // body — group rows by match with a divider
  clear(tbody);
  let lastMatchIdx = -1;
  for (let i = 0; i < state.rounds.length; i++) {
    const r = state.rounds[i];
    if (!r.submitted) continue;

    if (r.matchIdx !== lastMatchIdx) {
      const divider = el("tr", { className: "match-divider" });
      const td = el("td", {
        attrs: { colspan: state.entities.length + 1 },
        text: `Match ${r.matchIdx + 1} (${matchSize(r.matchIdx)} rounds)`,
      });
      divider.appendChild(td);
      tbody.appendChild(divider);
      lastMatchIdx = r.matchIdx;
    }

    // 1-based round index within its match
    let local = 0;
    for (let j = 0; j <= i; j++) {
      if (state.rounds[j].matchIdx === r.matchIdx) local += 1;
    }

    const tr = el("tr");
    tr.appendChild(el("td", { className: "row-label", text: `R${local}` }));

    for (const ent of state.entities) {
      const td = el("td");
      const s = fmt(r.scores[ent.id]);
      td.appendChild(el("span", { className: scoreClass(s), text: String(s) }));
      td.appendChild(el("span", {
        className: "bid-hands",
        text: `${r.bids[ent.id]} / ${r.hands[ent.id]}`,
      }));
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  // footer = totals + diffs
  clear(tfoot);
  const totalRow = el("tr");
  totalRow.appendChild(el("td", { className: "row-label", text: "Total" }));
  for (const ent of state.entities) {
    const td = el("td");
    const t = fmt(runningTotal(ent.id));
    td.appendChild(el("span", { className: scoreClass(t), text: String(t) }));
    totalRow.appendChild(td);
  }
  tfoot.appendChild(totalRow);

  const diffRow = el("tr");
  diffRow.appendChild(el("td", { className: "row-label", text: "Diff" }));
  for (const ent of state.entities) {
    const td = el("td");
    const d = diffFor(ent.id);
    td.appendChild(el("span", { className: scoreClass(d), text: fmtSigned(d) }));
    diffRow.appendChild(td);
  }
  tfoot.appendChild(diffRow);
}

/* ---------- boot ---------- */

document.addEventListener("DOMContentLoaded", () => {
  setupListeners();
  const restored = loadState();
  if (restored && restored.entities && restored.rounds) {
    state = restored;
    if (state.phase === "summary") {
      showScreen("summary-screen");
      renderSummary();
    } else {
      showScreen("play-screen");
      renderPlay();
    }
  }
});
