/* Call Bridge / Kachuful scorekeeper.
   Game = sequence of MATCHES. Each match has N rounds. Each round is 13 hands.
   Match winner (highest match total) earns +1; game ends with match-win standings. */

const STORAGE_KEY = "callbridge_state_v5";
const HANDS_PER_ROUND = 13;
const MIN_BID = 4;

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
/* Each round has 13 hands. Bids: 4–13. Hands won: 0–13. */

function bidMin() { return MIN_BID; }
function bidPlaceholder() { return `${MIN_BID}–${HANDS_PER_ROUND}`; }
function bidMax() { return HANDS_PER_ROUND; }
function handsPlaceholder() { return `0–${HANDS_PER_ROUND}`; }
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
      ? `Enter each team's combined bid for this round (${bidPlaceholder()}).`
      : `Enter each player's bid for this round (${bidPlaceholder()}).`;
    lockBtn.classList.remove("hidden");
    submitBtn.classList.add("hidden");
    backBtn.classList.add("hidden");
  } else {
    phaseTitle.textContent = "Hands won";
    phaseHint.textContent = state.mode === "teams"
      ? `Enter how many hands each team won this round (${handsPlaceholder()}).`
      : `Enter how many hands each player won this round (${handsPlaceholder()}).`;
    lockBtn.classList.add("hidden");
    submitBtn.classList.remove("hidden");
    backBtn.classList.remove("hidden");
  }

  const anySubmitted = state.rounds.some(rd => rd.submitted);
  document.getElementById("editPrevBtn").classList.toggle("hidden", !anySubmitted);
}

/* ---------- match / round totals ---------- */

function matchTotal(entityId, matchIdx) {
  let t = 0;
  for (const r of state.rounds) {
    if (r.matchIdx === matchIdx && r.submitted && r.scores[entityId] !== undefined) {
      t += r.scores[entityId];
    }
  }
  return t;
}

function isMatchComplete(matchIdx) {
  const rounds = state.rounds.filter(r => r.matchIdx === matchIdx);
  return rounds.length > 0 && rounds.every(r => r.submitted);
}

function matchWinners(matchIdx) {
  if (!isMatchComplete(matchIdx)) return null;
  const totals = Object.fromEntries(
    state.entities.map(e => [e.id, matchTotal(e.id, matchIdx)])
  );
  const max = Math.max(...Object.values(totals));
  const winners = state.entities.filter(e => totals[e.id] === max).map(e => e.id);
  return { winners, totals, tied: winners.length > 1 };
}

function matchWins(entityId) {
  let count = 0;
  for (let m = 0; m < state.matches.length; m++) {
    const result = matchWinners(m);
    if (result && !result.tied && result.winners[0] === entityId) count += 1;
  }
  return count;
}

function winnerLabel(matchIdx) {
  const result = matchWinners(matchIdx);
  if (!result) return null;
  if (result.tied) return "Tie";
  const ent = state.entities.find(e => e.id === result.winners[0]);
  return ent ? ent.name : null;
}

/* ---------- diff ---------- */

function diffFor(entityId, matchIdx) {
  const own = matchTotal(entityId, matchIdx);
  const others = state.entities
    .filter(e => e.id !== entityId)
    .map(e => matchTotal(e.id, matchIdx));
  if (others.length === 0) return 0;
  return own - Math.max(...others);
}

function makeDiffNode(entityId, matchIdx) {
  const node = el("div", { className: "diff" });
  const allEqual = state.entities.every(
    e => matchTotal(e.id, matchIdx) === matchTotal(entityId, matchIdx)
  );
  if (allEqual) {
    node.textContent = "Diff: tied";
    return node;
  }
  const d = diffFor(entityId, matchIdx);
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
  const mIdx = currentMatchIdx();

  for (const ent of state.entities) {
    const card = el("div", { className: "entity-card" });
    card.appendChild(el("div", { className: "name", text: ent.name }));
    card.appendChild(el("div", {
      className: "total",
      text: `Match total: ${fmt(matchTotal(ent.id, mIdx))}`,
    }));
    card.appendChild(el("div", {
      className: "total",
      text: `Match wins: ${matchWins(ent.id)}`,
    }));
    card.appendChild(makeDiffNode(ent.id, mIdx));

    if (state.phase === "bidding") {
      const input = el("input", {
        attrs: { type: "number", min: bidMin(), max: bidMax(), placeholder: bidPlaceholder() },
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

function readEntryInputs(kind, minVal = 0) {
  const maxVal = kind === "bid" ? bidMax() : handsMax();
  const inputs = document.querySelectorAll(`#entryGrid input[data-kind="${kind}"]`);
  const out = {};
  for (const node of inputs) {
    const v = node.value.trim();
    if (v === "") return null;
    const n = parseInt(v, 10);
    if (!Number.isFinite(n) || n < minVal || n > maxVal) return null;
    out[node.dataset.entity] = n;
  }
  return out;
}

/* ---------- bid / submit / edit ---------- */

function lockBids() {
  const bids = readEntryInputs("bid", bidMin());
  if (!bids) {
    alert(`Enter a bid for every player/team (whole number ${bidPlaceholder()}).`);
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
    alert(`Enter hands won for every player/team (whole number ${handsPlaceholder()}).`);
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
  const mIdx = currentMatchIdx();
  const result = matchWinners(mIdx);

  document.getElementById("roundTitle").textContent =
    `Match ${mIdx + 1} complete`;
  document.getElementById("roundSize").textContent =
    result
      ? (result.tied
        ? "This match ended in a tie — no match win awarded."
        : `Winner: ${winnerLabel(mIdx)} (+1 match win)`)
      : "Add another match or end the game.";

  const live = document.getElementById("standingsLive");
  clear(live);
  const sorted = [...state.entities].sort((a, b) => {
    const winDiff = matchWins(b.id) - matchWins(a.id);
    if (winDiff !== 0) return winDiff;
    return matchTotal(b.id, mIdx) - matchTotal(a.id, mIdx);
  });
  for (const ent of sorted) {
    const card = el("div", { className: "entity-card" });
    card.appendChild(el("div", { className: "name", text: ent.name }));
    const t = fmt(matchTotal(ent.id, mIdx));
    card.appendChild(el("div", {
      className: "total " + scoreClass(t),
      text: `This match: ${t}`,
    }));
    card.appendChild(el("div", {
      className: "total",
      text: `Match wins: ${matchWins(ent.id)}`,
    }));
    if (result && !result.tied && result.winners[0] === ent.id) {
      card.appendChild(el("div", { className: "match-winner-badge", text: "Match winner" }));
    }
    card.appendChild(makeDiffNode(ent.id, mIdx));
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

function renderScoreboard() {
  buildTable(document.getElementById("scoreboard"), { showMatchWinsFooter: true });
}

function renderSummary() {
  const standings = state.entities.map(e => ({
    name: e.name,
    wins: matchWins(e.id),
  })).sort((a, b) => b.wins - a.wins);

  const ol = document.getElementById("standings");
  clear(ol);
  for (const t of standings) {
    const li = el("li");
    li.appendChild(document.createTextNode(t.name + " "));
    const label = t.wins === 1 ? "1 match" : `${t.wins} matches`;
    li.appendChild(el("span", { className: "score " + scoreClass(t.wins), text: label }));
    ol.appendChild(li);
  }

  const results = document.getElementById("matchResults");
  clear(results);
  for (let mIdx = 0; mIdx < state.matches.length; mIdx++) {
    if (!isMatchComplete(mIdx)) continue;

    const card = el("div", { className: "match-result-card" });
    const heading = el("div", { className: "match-result-heading" });
    heading.appendChild(el("strong", { text: `Match ${mIdx + 1}` }));
    heading.appendChild(document.createTextNode(` · ${matchSize(mIdx)} rounds · `));
    const winnerText = winnerLabel(mIdx);
    heading.appendChild(el("span", {
      className: winnerText === "Tie" ? "match-tie" : "match-winner-badge",
      text: winnerText === "Tie" ? "Tie" : `Won by ${winnerText}`,
    }));
    card.appendChild(heading);

    const totals = el("div", { className: "match-result-totals" });
    const sorted = [...state.entities].sort(
      (a, b) => matchTotal(b.id, mIdx) - matchTotal(a.id, mIdx)
    );
    for (const ent of sorted) {
      const score = fmt(matchTotal(ent.id, mIdx));
      const row = el("div", { className: "match-result-row" });
      row.appendChild(el("span", { text: ent.name }));
      row.appendChild(el("span", { className: "score " + scoreClass(score), text: String(score) }));
      totals.appendChild(row);
    }
    card.appendChild(totals);
    results.appendChild(card);
  }

  buildTable(document.getElementById("finalBoard"), { showMatchWinsFooter: true });
}

function buildTable(tbl, options = {}) {
  const showMatchWinsFooter = options.showMatchWinsFooter === true;
  const thead = tbl.querySelector("thead");
  const tbody = tbl.querySelector("tbody");
  const tfoot = tbl.querySelector("tfoot");

  clear(thead);
  const headerRow = el("tr");
  headerRow.appendChild(el("th", { className: "row-label", text: "Round" }));
  for (const ent of state.entities) headerRow.appendChild(el("th", { text: ent.name }));
  thead.appendChild(headerRow);

  clear(tbody);
  let lastMatchIdx = -1;
  for (let i = 0; i < state.rounds.length; i++) {
    const r = state.rounds[i];
    if (!r.submitted) continue;

    if (r.matchIdx !== lastMatchIdx) {
      if (lastMatchIdx !== -1) appendMatchFooter(tbody, lastMatchIdx);

      const divider = el("tr", { className: "match-divider" });
      const td = el("td", {
        attrs: { colspan: state.entities.length + 1 },
        text: `Match ${r.matchIdx + 1} (${matchSize(r.matchIdx)} rounds)`,
      });
      divider.appendChild(td);
      tbody.appendChild(divider);
      lastMatchIdx = r.matchIdx;
    }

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

  if (lastMatchIdx !== -1) appendMatchFooter(tbody, lastMatchIdx);

  clear(tfoot);
  if (showMatchWinsFooter) {
    const winsRow = el("tr");
    winsRow.appendChild(el("td", { className: "row-label", text: "Match wins" }));
    for (const ent of state.entities) {
      const td = el("td");
      const w = matchWins(ent.id);
      td.appendChild(el("span", { className: scoreClass(w), text: String(w) }));
      winsRow.appendChild(td);
    }
    tfoot.appendChild(winsRow);
  }
}

function appendMatchFooter(tbody, matchIdx) {
  const totalRow = el("tr", { className: "match-footer" });
  totalRow.appendChild(el("td", { className: "row-label", text: "Match total" }));
  for (const ent of state.entities) {
    const td = el("td");
    const t = fmt(matchTotal(ent.id, matchIdx));
    td.appendChild(el("span", { className: scoreClass(t), text: String(t) }));
    totalRow.appendChild(td);
  }
  tbody.appendChild(totalRow);

  if (!isMatchComplete(matchIdx)) return;

  const result = matchWinners(matchIdx);
  const winnerRow = el("tr", { className: "match-footer winner-row" });
  winnerRow.appendChild(el("td", {
    className: "row-label",
    text: result.tied ? "Result" : "Winner",
  }));
  if (result.tied) {
    const td = el("td", { attrs: { colspan: String(state.entities.length) } });
    td.appendChild(el("span", { className: "match-tie", text: "Tie" }));
    winnerRow.appendChild(td);
  } else {
    for (const ent of state.entities) {
      const td = el("td");
      if (result.winners[0] === ent.id) {
        td.appendChild(el("span", { className: "match-winner-badge", text: ent.name }));
      }
      winnerRow.appendChild(td);
    }
  }
  tbody.appendChild(winnerRow);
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
