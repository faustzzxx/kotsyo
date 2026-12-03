(() => {
  "use strict";

  const zone = "Asia/Manila";
  const app = document.querySelector("#app");
  const state = {
    page: "overview",
    selected: localDay(new Date()),
    teams: [],
    games: [],
    injuries: [],
    query: "",
    busy: false,
    queuedRefresh: false,
    updatedAt: ""
  };
  const labels = {
    overview: "Overview",
    schedule: "Upcoming games",
    scoreboard: "Games & scores",
    teams: "Teams",
    players: "Players",
    injuries: "Injury report",
    form: "Recent form",
    search: "Search"
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  function localDay(date) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const part = name => parts.find(item => item.type === name)?.value || "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  }
  function shiftDay(day, amount) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  }
  function apiDate(day) { return day.replaceAll("-", ""); }
  function formatDate(day, options = { weekday: "long", month: "long", day: "numeric" }) {
    return new Intl.DateTimeFormat("en-PH", { ...options, timeZone: zone })
      .format(new Date(`${day}T12:00:00+08:00`));
  }
  function formatTime(value, options = { hour: "numeric", minute: "2-digit" }) {
    return new Intl.DateTimeFormat("en-PH", { ...options, timeZone: zone }).format(new Date(value));
  }
  function dateStamp() { return formatTime(new Date(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function errorView(error) {
    const detail = error instanceof Error ? error.message : "The data provider could not be reached.";
    const hint = /snapshot returned HTTP 404/i.test(detail)
      ? 'No data snapshot is available yet. On GitHub, run the "Publish Courtside NBA" workflow from the Actions tab; the first deployment generates these files.'
      : "NBA feeds are provided by ESPN and may be delayed, incomplete, or unavailable. Try again later.";
    return `<div class="error-state"><span>ⓘ</span><p>${esc(detail)}</p><p>${esc(hint)}</p><button class="button small" data-retry>Try again</button></div>`;
  }
  async function getJson(path, params = {}) {
    let file;
    if (path === "scoreboard") {
      if (!/^\d{8}$/.test(params.dates || "")) throw new Error("A valid scoreboard date is required.");
      file = `./data/scoreboard/${params.dates}.json`;
    } else if (path === "teams") {
      file = "./data/teams.json";
    } else if (path === "standings") {
      file = "./data/standings.json";
    } else if (path === "injuries") {
      file = "./data/injuries.json";
    } else if (path === "meta") {
      file = "./data/meta.json";
    } else {
      const rosterMatch = path.match(/^teams\/(\d{1,3})\/roster$/);
      if (!rosterMatch) throw new Error("Unknown static NBA data file.");
      file = `./data/rosters/${rosterMatch[1]}.json`;
    }
    const response = await fetch(file, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!response.ok) throw new Error(`NBA data snapshot returned HTTP ${response.status}.`);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("json")) throw new Error("NBA provider returned an unexpected response.");
    return response.json();
  }
  function dataSource() {
    return `<div class="source-stamp">Source: <a href="https://www.espn.com/nba/" target="_blank" rel="noopener noreferrer">ESPN NBA data ↗</a><span>·</span><span data-snapshot-time>Static snapshot</span></div>`;
  }
  function title(eyebrow, heading, description, button = "") {
    return `<div class="page-title"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(heading)}</h1><p>${esc(description)}</p></div>${button}</div>`;
  }
  function loading(text = "Loading NBA data…") {
    return `<div class="loading-state">${esc(text)}</div>`;
  }
  function empty(text) {
    return `<div class="empty-state">${esc(text)}</div>`;
  }
  function getEvents(data) { return Array.isArray(data?.events) ? data.events : []; }
  function getCompetitors(game) { return game?.competitions?.[0]?.competitors || []; }
  function teamName(team) { return team?.displayName || team?.name || "Team"; }
  function teamLogo(team) { return team?.logo || team?.logos?.[0]?.href || ""; }
  function getTeams(data) {
    const found = new Map();
    const walk = node => {
      if (!node || typeof node !== "object") return;
      if (node.team?.id && teamName(node.team) !== "Team") found.set(String(node.team.id), node.team);
      if (Array.isArray(node.teams)) node.teams.forEach(entry => {
        const team = entry?.team || entry;
        if (team?.id && (team.displayName || team.name)) found.set(String(team.id), team);
      });
      Object.values(node).forEach(value => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === "object") walk(value);
      });
    };
    walk(data);
    return Array.from(found.values()).sort((a, b) => teamName(a).localeCompare(teamName(b)));
  }
  function teamImage(team, small = false) {
    const label = team?.abbreviation || teamName(team).slice(0, 3).toUpperCase();
    const logo = teamLogo(team);
    return logo
      ? `<img class="team-logo${small ? " small" : ""}" src="${esc(logo)}" alt="${esc(teamName(team))} logo" loading="lazy">`
      : `<span class="team-fallback${small ? " small" : ""}" aria-label="${esc(teamName(team))}">${esc(label)}</span>`;
  }
  function gameStatus(game) {
    const type = game?.status?.type || {};
    const detail = type.detail || type.shortDetail || "";
    if (/postpon|cancel/i.test(`${detail} ${type.name || ""}`)) return "Postponed";
    if (type.state === "in") return "Live";
    if (type.state === "post" || type.name === "STATUS_FINAL") return "Final";
    return "Scheduled";
  }
  function gameCard(game) {
    const sides = getCompetitors(game);
    const away = sides.find(item => item.homeAway === "away") || sides[0] || {};
    const home = sides.find(item => item.homeAway === "home") || sides[1] || {};
    const status = gameStatus(game);
    const kickoff = new Date(game.date).getTime();
    const remaining = kickoff - Date.now();
    const countdown = status === "Scheduled" && remaining > 0
      ? remaining < 86400000
        ? `${Math.floor(remaining / 3600000)}h ${Math.floor((remaining % 3600000) / 60000)}m`
        : `${Math.floor(remaining / 86400000)}d ${Math.floor((remaining % 86400000) / 3600000)}h`
      : "";
    const center = status === "Scheduled"
      ? `${formatTime(game.date)} PHT`
      : (game.status?.type?.shortDetail || status);
    return `<article class="game-row">
      <div class="game-side away">${teamImage(away.team)}<div class="team-info"><div class="team-name">${esc(teamName(away.team))}</div><div class="team-abbr">${esc(away.team?.abbreviation || "")}</div></div>${status === "Final" || status === "Live" ? `<b class="game-score">${esc(away.score ?? "—")}</b>` : ""}</div>
      <div class="game-center"><div class="game-state ${status.toLowerCase()}">${status === "Live" ? "● LIVE" : esc(status)}</div><div class="game-time">${esc(center)}</div>${countdown ? `<div class="countdown" data-start="${kickoff}">in ${esc(countdown)}</div>` : ""}</div>
      <div class="game-side home">${status === "Final" || status === "Live" ? `<b class="game-score">${esc(home.score ?? "—")}</b>` : ""}<div class="team-info"><div class="team-name">${esc(teamName(home.team))}</div><div class="team-abbr">${esc(home.team?.abbreviation || "")}</div></div>${teamImage(home.team)}</div>
    </article>`;
  }
  function renderGames(games, message = "No games scheduled for this date.") {
    return games.length ? games.map(gameCard).join("") : empty(message);
  }
  async function fetchGames(start, days) {
    const result = [];
    for (let offset = 0; offset < days; offset += 6) {
      const batch = Array.from({ length: Math.min(6, days - offset) }, (_, index) => {
        const day = shiftDay(start, offset + index);
        return getJson("scoreboard", { dates: apiDate(day) });
      });
      result.push(...(await Promise.all(batch)).flatMap(getEvents));
    }
    return Array.from(new Map(result.map(game => [String(game.id), game])).values());
  }
  function standingsEntries(data) {
    const entries = [];
    const walk = node => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node.entries)) node.entries.forEach(entry => {
        const stats = entry.stats || [];
        const stat = (...names) => {
          for (const name of names) {
            const value = stats.find(item => item.name === name || item.abbreviation === name);
            if (value) return value.displayValue ?? value.value;
          }
          return "";
        };
        const team = entry.team || {};
        if (team.id) entries.push({
          team,
          record: stat("overall", "wins") || (stat("wins") !== "" ? `${stat("wins")}-${stat("losses")}` : ""),
          pct: stat("winPercent", "PCT")
        });
      });
      Object.values(node).forEach(value => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === "object") walk(value);
      });
    };
    walk(data);
    return entries.slice(0, 10);
  }
  function standingsTable(entries) {
    return entries.length
      ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Team</th><th>W-L</th><th>PCT</th></tr></thead><tbody>${entries.map(entry =>
        `<tr><td><span class="table-team">${teamImage(entry.team, true)}${esc(entry.team.abbreviation || teamName(entry.team))}</span></td><td>${esc(entry.record || "—")}</td><td>${esc(entry.pct || "—")}</td></tr>`
      ).join("")}</tbody></table></div>`
      : empty("Standings are unavailable from the provider right now.");
  }
  function teamCards(teams, query = "") {
    const normalized = query.trim().toLowerCase();
    const matching = teams.filter(team => `${teamName(team)} ${team.abbreviation || ""}`.toLowerCase().includes(normalized));
    return matching.length
      ? matching.map(team => `<article class="team-card">${teamImage(team)}<div class="team-card-info"><strong>${esc(teamName(team))}</strong><small>${esc(team.abbreviation || "NBA")} · League directory</small></div></article>`).join("")
      : empty(normalized ? `No teams match “${query}”.` : "No teams returned by the provider.");
  }
  function renderCalendar() {
    const dates = Array.from({ length: 14 }, (_, index) => shiftDay(state.selected, index - 3));
    return dates.map(day => {
      const hasGames = state.games.some(game => localDay(new Date(game.date)) === day);
      const weekday = new Intl.DateTimeFormat("en-PH", { timeZone: zone, weekday: "short" })
        .format(new Date(`${day}T12:00:00+08:00`));
      return `<button type="button" class="calendar-day ${day === state.selected ? "selected" : ""} ${hasGames ? "has-games" : ""}" data-select-day="${day}"><small>${esc(weekday)}</small><b>${Number(day.slice(8, 10))}</b><i></i></button>`;
    }).join("");
  }
  function scheduleMarkup(isUpcoming) {
    const sectionTitle = isUpcoming ? "Upcoming games" : "Games & results";
    return `${title(isUpcoming ? "NBA SCHEDULE · ASIA/MANILA" : "LIVE SCOREBOARD", sectionTitle, isUpcoming ? "Browse the schedule by date. Tip-off times are converted to Philippine time." : "Scores, game status and start times from the NBA scoreboard.", '<button class="button" data-refresh>↻ Refresh</button>')}
      <section class="panel calendar-panel"><div class="calendar-controls"><div class="date-controls"><button class="button square" data-day-shift="-1" aria-label="Previous day">‹</button><button class="button square" data-day-shift="1" aria-label="Next day">›</button>${isUpcoming ? '<button class="button" data-today>Today</button>' : ""}<strong id="selected-date-label">${esc(formatDate(state.selected))}</strong></div><div class="filter-controls">${isUpcoming ? '<select id="team-filter" class="field"><option value="">All teams</option></select>' : ""}<label class="date-picker"><span>▦</span><input type="date" id="schedule-date" aria-label="Choose schedule date" value="${esc(state.selected)}"></label></div></div>${isUpcoming ? `<div id="calendar-strip" class="calendar-strip">${renderCalendar()}</div><div class="calendar-shortcuts"><button data-day-shift="-7">← Previous week</button><button data-day-shift="7">Next week →</button></div>` : ""}</section>
      <section class="panel section-panel"><div class="section-head"><div><h2 id="schedule-heading">${isUpcoming ? "Matchups" : "Scoreboard"}</h2><p id="schedule-subheading">NBA games in Philippine local time</p></div><span class="count-pill" id="game-count">— games</span></div><div id="schedule-games">${loading()}</div>${dataSource()}</section>
      ${isUpcoming ? `<section class="panel section-panel"><div class="section-head"><div><h2>Coming up</h2><p>Upcoming matchups grouped by Philippine local date</p></div></div><div id="coming-up">${loading()}</div></section>` : ""}
      <p class="data-disclaimer">All schedule times are displayed in Asia/Manila. Schedule status and data may change; confirm late updates with the official league source.</p>`;
  }
  function pageMarkup(page) {
    if (page === "overview") return `${title("COURTSIDE BRIEFING", "The Association, at a glance.", "Live NBA context, schedules and scores. All tip-off times shown in Philippine time.", '<button class="button" data-refresh>↻ Refresh data</button>')}
      <div class="metrics-grid"><article class="panel metric"><div><span>Games in next 7 days</span><strong id="metric-games">—</strong><small>Upcoming scoreboard feed</small></div><b class="metric-icon">▦</b></article><article class="panel metric"><div><span>NBA teams</span><strong id="metric-teams">—</strong><small>League directory</small></div><b class="metric-icon">♧</b></article><article class="panel metric"><div><span>Data refresh</span><strong id="metric-updated">—</strong><small>Provider timestamp · PHT</small></div><b class="metric-icon">◷</b></article></div>
      <div class="dashboard-grid"><section class="panel section-panel"><div class="section-head"><div><h2>Next NBA games</h2><p>Upcoming matchups · Philippines time</p></div><a href="#schedule">View schedule →</a></div><div id="dashboard-games">${loading()}</div>${dataSource()}</section><section class="panel section-panel"><div class="section-head"><div><h2>League standings</h2><p>ESPN data feed</p></div></div><div id="dashboard-standings">${loading("Loading standings…")}</div>${dataSource()}</section></div>
      <section class="panel section-panel"><div class="section-head"><div><h2>Around the league</h2><a href="#teams">All teams →</a></div></div><div class="quick-grid"><a href="#scoreboard"><b>Games &amp; results</b><span>Live scores and completed matchups</span></a><a href="#players"><b>NBA players</b><span>Current team rosters</span></a><a href="#injuries"><b>Injury tracker</b><span>Latest availability feed</span></a><a href="#form"><b>Team form</b><span>Recent completed games</span></a></div></section>`;
    if (page === "schedule") return scheduleMarkup(true);
    if (page === "scoreboard") return scheduleMarkup(false);
    if (page === "teams" || page === "search") return `${title(page === "search" ? "SEARCH THE LEAGUE" : "LEAGUE DIRECTORY", page === "search" ? "Find a team." : "NBA teams", "Official team names and logos from the NBA data provider.")}<div class="directory-toolbar"><label class="search-input"><span>⌕</span><input id="team-search" type="search" placeholder="Find a team…" aria-label="Find a team" value="${page === "search" ? esc(state.query) : ""}"></label></div><div id="teams-grid" class="team-grid">${loading("Loading teams…")}</div>${dataSource()}`;
    if (page === "players") return `${title("PLAYER DIRECTORY", "NBA players", "Browse the current roster for any team from the ESPN NBA data feed.", '<button class="button" data-refresh>↻ Refresh</button>')}<div class="directory-toolbar"><label>Team <select id="player-team-filter" class="field"><option>Loading teams…</option></select></label></div><section class="panel section-panel table-panel"><div id="player-list">${loading("Loading NBA players…")}</div>${dataSource()}</section>`;
    if (page === "injuries") return `${title("PLAYER AVAILABILITY", "Injury report", "Choose a team to see reported player injuries. Statuses may be incomplete or delayed.", '<button class="button" data-refresh>↻ Refresh</button>')}<div class="notice-warning">Availability can change quickly. Confirm the latest official team report before game time.</div><div class="directory-toolbar injury-filter"><label for="injury-team-filter">Filter by team</label><select id="injury-team-filter" class="field"><option value="">All teams</option></select></div><section class="panel section-panel"><div id="injury-list">${loading("Loading availability report…")}</div>${dataSource()}</section>`;
    if (page === "form") return `${title("RECENT COMPLETED GAMES", "Recent team form", "Each team’s latest completed games returned in a rolling 30-day scoreboard window.", '<button class="button" data-refresh>↻ Refresh</button>')}<div id="recent-form" class="form-grid">${loading("Loading completed games…")}</div>${dataSource()}`;
    return `${title("COURTSIDE", "Page not found", "Choose a section from the navigation.")}`;
  }
  function setPageFromHash() {
    const page = location.hash.slice(1);
    state.page = labels[page] ? page : "overview";
    $("#page-label").textContent = labels[state.page];
    document.title = `${labels[state.page]} · Courtside NBA`;
    document.querySelectorAll("[data-nav]").forEach(link => {
      const active = link.dataset.nav === state.page;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    $("#sidebar").classList.remove("open");
    $("#mobile-scrim").classList.remove("show");
    app.innerHTML = pageMarkup(state.page);
    initializePage();
  }
  function showError(target, error) {
    if (target) target.innerHTML = errorView(error);
  }
  async function loadSnapshotTime() {
    const metadata = await getJson("meta");
    if (!metadata.updatedAt) throw new Error("The published NBA data snapshot has no update timestamp.");
    state.updatedAt = formatTime(metadata.updatedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    document.querySelectorAll("[data-snapshot-time]").forEach(element => {
      element.textContent = `Snapshot updated ${state.updatedAt} PHT`;
    });
  }
  async function loadTeams() {
    const data = await getJson("teams", { limit: "1000" });
    state.teams = getTeams(data);
    const metric = $("#metric-teams");
    if (metric) metric.textContent = String(state.teams.length || "—");
    return data;
  }
  async function loadOverview() {
    const upcoming = fetchGames(localDay(new Date()), 7);
    const teams = loadTeams();
    const standings = getJson("standings");
    const results = await Promise.allSettled([upcoming, teams, standings]);
    if (results[0].status === "fulfilled") {
      state.games = results[0].value;
      const next = state.games.filter(game => gameStatus(game) === "Scheduled" && new Date(game.date) >= new Date())
        .sort((a, b) => new Date(a.date) - new Date(b.date));
      $("#metric-games").textContent = String(next.length);
      $("#metric-updated").textContent = state.updatedAt;
      $("#dashboard-games").innerHTML = renderGames(next.slice(0, 5), "No upcoming games in the current scoreboard feed.");
    } else showError($("#dashboard-games"), results[0].reason);
    if (results[1].status === "fulfilled") {
      $("#metric-teams").textContent = String(state.teams.length || "—");
    } else {
      $("#metric-teams").textContent = "—";
      $("#metric-teams").title = results[1].reason?.message || "Team data unavailable.";
    }
    if (results[2].status === "fulfilled") {
      if (results[2].value?.error) showError($("#dashboard-standings"), new Error(results[2].value.error));
      else $("#dashboard-standings").innerHTML = standingsTable(standingsEntries(results[2].value));
    } else showError($("#dashboard-standings"), results[2].reason);
  }
  function scheduleRender() {
    syncScheduleControls();
    const filter = $("#team-filter")?.value || "";
    const selected = state.games.filter(game => localDay(new Date(game.date)) === state.selected)
      .filter(game => !filter || getCompetitors(game).some(side =>
        teamName(side.team) === filter || side.team?.abbreviation === filter));
    const heading = $("#schedule-heading");
    if (heading) heading.textContent = state.page === "schedule" ? "Matchups" : "Scoreboard";
    const subheading = $("#schedule-subheading");
    if (subheading) subheading.textContent = `Schedule for ${state.selected} · PHT`;
    const count = $("#game-count");
    if (count) count.textContent = `${selected.length} games`;
    const target = $("#schedule-games");
    if (target) target.innerHTML = renderGames(selected);
    const coming = $("#coming-up");
    if (coming) {
      const future = state.games.filter(game => gameStatus(game) === "Scheduled" &&
        new Date(game.date) >= new Date() &&
        (!filter || getCompetitors(game).some(side => teamName(side.team) === filter || side.team?.abbreviation === filter)))
        .sort((a, b) => new Date(a.date) - new Date(b.date));
      const groups = new Map();
      future.forEach(game => {
        const day = localDay(new Date(game.date));
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(game);
      });
      coming.innerHTML = groups.size
        ? Array.from(groups.entries()).map(([day, games]) =>
          `<div class="group-label">${day === localDay(new Date()) ? "Today" : day === shiftDay(localDay(new Date()), 1) ? "Tomorrow" : esc(formatDate(day))} · ${games.length} ${games.length === 1 ? "game" : "games"}</div>${games.map(gameCard).join("")}`).join("")
        : empty("No upcoming games were returned for this schedule window.");
    }
  }
  function syncScheduleControls() {
    const dateLabel = $("#selected-date-label");
    if (dateLabel) dateLabel.textContent = formatDate(state.selected);
    const picker = $("#schedule-date");
    if (picker && picker.value !== state.selected) picker.value = state.selected;
    const strip = $("#calendar-strip");
    if (strip) strip.innerHTML = renderCalendar();
  }
  async function loadSchedulePage() {
    const teams = state.page === "schedule" ? loadTeams() : Promise.resolve([]);
    const games = fetchGames(state.selected, state.page === "schedule" ? 14 : 1);
    $("#schedule-games").innerHTML = loading("Loading NBA schedule…");
    const results = await Promise.allSettled([teams, games]);
    if (results[0].status === "fulfilled" && state.page === "schedule") {
      const select = $("#team-filter");
      if (select) {
        const value = select.value;
        select.innerHTML = `<option value="">All teams</option>${state.teams.map(team => `<option>${esc(teamName(team))}</option>`).join("")}`;
        select.value = value;
      }
    }
    if (results[1].status === "fulfilled") {
      state.games = results[1].value;
      scheduleRender();
    } else showError($("#schedule-games"), results[1].reason);
  }
  async function loadTeamDirectory() {
    try {
      await loadTeams();
      const target = $("#teams-grid");
      const input = $("#team-search");
      const query = state.page === "search" ? state.query : "";
      if (input) input.value = query;
      if (target) target.innerHTML = teamCards(state.teams, query);
    } catch (error) { showError($("#teams-grid"), error); }
  }
  async function loadRoster() {
    const target = $("#player-list");
    const select = $("#player-team-filter");
    const team = state.teams.find(item => String(item.id) === select?.value) || state.teams[0];
    if (!team) {
      target.innerHTML = empty("No teams were returned by the provider.");
      return;
    }
    target.innerHTML = loading("Loading team roster…");
    try {
      const data = await getJson(`teams/${encodeURIComponent(team.id)}/roster`);
      const players = (data?.athletes || []).map(player => ({
        name: player.displayName || player.fullName || "Player",
        position: player.position?.abbreviation || player.position?.name || "—"
      })).sort((a, b) => a.name.localeCompare(b.name));
      target.innerHTML = players.length
        ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Player</th><th>Team</th><th>Position</th></tr></thead><tbody>${players.map(player => `<tr><td>${esc(player.name)}</td><td>${esc(team.abbreviation || teamName(team))}</td><td>${esc(player.position)}</td></tr>`).join("")}</tbody></table></div>`
        : empty("No players were returned by the provider.");
    } catch (error) { showError(target, error); }
  }
  async function loadPlayers() {
    try {
      await loadTeams();
      const select = $("#player-team-filter");
      select.innerHTML = state.teams.map(team => `<option value="${esc(team.id)}">${esc(teamName(team))}</option>`).join("");
      select.addEventListener("change", loadRoster);
      await loadRoster();
    } catch (error) { showError($("#player-list"), error); }
  }
  function collectInjuries(data) {
    const found = [];
    const seen = new Set();
    const add = (item, fallbackTeam) => {
      const athlete = item.athlete || item.player || {};
      const name = athlete.displayName || athlete.fullName;
      const team = item.team?.displayName || item.team?.name || fallbackTeam;
      const key = `${athlete.id || name}-${team}`;
      if (!name || seen.has(key)) return;
      seen.add(key);
      found.push({
        name, team: team || "Team not provided",
        status: item.status || item.type?.description || "Status not specified",
        detail: item.details?.detail || item.shortComment || item.longComment || item.details?.type || "No additional details supplied"
      });
    };
    const walk = (node, fallbackTeam = "") => {
      if (!node || typeof node !== "object") return;
      const team = node.team?.displayName || node.team?.name || node.displayName || fallbackTeam;
      if (Array.isArray(node.injuries)) node.injuries.forEach(item => {
        if (item?.athlete || item?.player) add(item, team);
        else walk(item, team);
      });
      Object.entries(node).forEach(([key, value]) => {
        if (key === "injuries" || !value || typeof value !== "object") return;
        if (Array.isArray(value)) value.forEach(item => walk(item, team));
        else walk(value, team);
      });
    };
    walk(data);
    return found;
  }
  function renderInjuries() {
    const selected = $("#injury-team-filter")?.value || "";
    const items = state.injuries.filter(item => !selected || item.team.toLowerCase() === selected.toLowerCase());
    const target = $("#injury-list");
    target.innerHTML = items.length
      ? items.map(item => `<div class="injury-row"><div><strong>${esc(item.name)}</strong><small>${esc(item.team)} · ${esc(item.detail)}</small></div><span class="status-badge">${esc(item.status)}</span></div>`).join("")
      : `<div class="empty-state">No injury entries returned${selected ? ` for ${esc(selected)}` : ""}.<small>This does not guarantee every player is healthy; the provider may not have supplied injury information.</small></div>`;
  }
  async function loadInjuries() {
    const target = $("#injury-list");
    try {
      const [teamData, injuryData] = await Promise.all([getJson("teams", { limit: "1000" }), getJson("injuries")]);
      state.teams = getTeams(teamData);
      state.injuries = collectInjuries(injuryData);
      const select = $("#injury-team-filter");
      select.innerHTML = `<option value="">All teams</option>${state.teams.map(team => `<option>${esc(teamName(team))}</option>`).join("")}`;
      select.addEventListener("change", renderInjuries);
      renderInjuries();
    } catch (error) { showError(target, error); }
  }
  async function loadForm() {
    const target = $("#recent-form");
    try {
      const [teamData, games] = await Promise.all([
        getJson("teams", { limit: "1000" }),
        fetchGames(shiftDay(localDay(new Date()), -29), 30)
      ]);
      state.teams = getTeams(teamData);
      state.games = games;
      const byTeam = new Map(state.teams.map(team => [String(team.id), { team, games: [] }]));
      games.filter(game => gameStatus(game) === "Final").sort((a, b) => new Date(b.date) - new Date(a.date))
        .forEach(game => getCompetitors(game).forEach(side => {
          const item = byTeam.get(String(side.team?.id));
          const opponent = getCompetitors(game).find(other => String(other.team?.id) !== String(side.team?.id));
          if (item && item.games.length < 5) item.games.push({
            won: Boolean(side.winner),
            opponent: opponent?.team?.abbreviation || teamName(opponent?.team),
            score: `${side.score ?? "—"}-${opponent?.score ?? "—"}`
          });
        }));
      target.innerHTML = Array.from(byTeam.values()).map(({ team, games: recent }) => {
        const wins = recent.filter(game => game.won).length;
        return `<article class="form-card"><div class="form-card-head">${teamImage(team)}<div class="form-team"><strong>${esc(teamName(team))}</strong><small>Last ${recent.length} games · ${wins}W-${recent.length - wins}L</small></div><div class="form-dots">${recent.map(game => `<i class="${game.won ? "win" : "loss"}">${game.won ? "W" : "L"}</i>`).join("")}</div></div><div class="form-results">${recent.map(game => `<span><b class="${game.won ? "win" : "loss"}">${game.won ? "W" : "L"}</b> vs ${esc(game.opponent)} ${esc(game.score)}</span>`).join("") || "<span>No completed games returned</span>"}</div></article>`;
      }).join("") || empty("No teams returned by the provider.");
    } catch (error) { showError(target, error); }
  }
  async function initializePage() {
    if (state.busy) {
      state.queuedRefresh = true;
      return;
    }
    state.busy = true;
    try {
      await loadSnapshotTime();
      if (state.page === "overview") await loadOverview();
      else if (state.page === "schedule" || state.page === "scoreboard") await loadSchedulePage();
      else if (state.page === "teams" || state.page === "search") await loadTeamDirectory();
      else if (state.page === "players") await loadPlayers();
      else if (state.page === "injuries") await loadInjuries();
      else if (state.page === "form") await loadForm();
    } catch (error) {
      const targets = ["#dashboard-games", "#dashboard-standings", "#schedule-games", "#coming-up",
        "#teams-grid", "#player-list", "#injury-list", "#recent-form"].map(selector => $(selector)).filter(Boolean);
      targets.forEach(target => showError(target, error));
    } finally {
      state.busy = false;
      if (state.queuedRefresh) {
        state.queuedRefresh = false;
        initializePage();
      }
    }
  }
  function updateCountdowns() {
    document.querySelectorAll("[data-start]").forEach(element => {
      const remaining = Number(element.dataset.start) - Date.now();
      if (remaining <= 0) {
        element.remove();
        return;
      }
      const text = remaining < 86400000
        ? `${Math.floor(remaining / 3600000)}h ${Math.floor((remaining % 3600000) / 60000)}m`
        : `${Math.floor(remaining / 86400000)}d ${Math.floor((remaining % 86400000) / 3600000)}h`;
      element.textContent = `in ${text}`;
    });
  }
  app.addEventListener("click", event => {
    if (event.target.closest("[data-retry], [data-refresh]")) {
      initializePage();
      return;
    }
    const shiftButton = event.target.closest("[data-day-shift]");
    const dayButton = event.target.closest("[data-select-day]");
    if (shiftButton) {
      state.selected = shiftDay(state.selected, Number(shiftButton.dataset.dayShift));
      syncScheduleControls();
      initializePage();
    } else if (event.target.closest("[data-today]")) {
      state.selected = localDay(new Date());
      syncScheduleControls();
      initializePage();
    } else if (dayButton) {
      state.selected = dayButton.dataset.selectDay;
      syncScheduleControls();
      initializePage();
    }
  });
  app.addEventListener("change", event => {
    if (event.target.id === "schedule-date" && /^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) {
      state.selected = event.target.value;
      syncScheduleControls();
      initializePage();
    } else if (event.target.id === "team-filter") {
      scheduleRender();
    }
  });
  app.addEventListener("input", event => {
    if (event.target.id === "team-search") {
      state.query = event.target.value;
      const target = $("#teams-grid");
      if (target && state.teams.length) target.innerHTML = teamCards(state.teams, event.target.value);
    }
  });
  $("#global-search").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      state.query = event.currentTarget.value.trim();
      location.hash = "search";
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      $("#global-search").focus();
    }
  });
  $("#menu-button").addEventListener("click", () => {
    $("#sidebar").classList.add("open");
    $("#mobile-scrim").classList.add("show");
  });
  $("#mobile-scrim").addEventListener("click", () => {
    $("#sidebar").classList.remove("open");
    $("#mobile-scrim").classList.remove("show");
  });
  window.addEventListener("hashchange", setPageFromHash);
  window.setInterval(updateCountdowns, 60000);
  setPageFromHash();
})();
