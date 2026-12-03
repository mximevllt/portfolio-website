const loginForm = document.querySelector("[data-admin-login]");
const tokenInput = document.querySelector("[data-admin-token]");
const logoutButton = document.querySelector("[data-admin-logout]");
const refreshButton = document.querySelector("[data-admin-refresh]");
const statusNode = document.querySelector("[data-admin-status]");
const dashboard = document.querySelector("[data-admin-dashboard]");
const tableBody = document.querySelector("[data-admin-visitors]");
const apartmentTableBody = document.querySelector("[data-admin-apartment-visitors]");
const eventsBody = document.querySelector("[data-admin-events]");
const totalVisitorsNode = document.querySelector("[data-total-visitors]");
const totalVisitsNode = document.querySelector("[data-total-visits]");
const updatedAtNode = document.querySelector("[data-updated-at]");

const tokenKey = "portfolio-admin-token";
let refreshTimer = 0;
let latestVisitsExpanded = true;
let journeysByIp = new Map();
let latestDashboardData = null;
let journeyRequestId = 0;
let dashboardRequestId = 0;
let journeysLoading = false;
const VISIT_GAP_MS = 5 * 60 * 1000;

function getToken() {
  return sessionStorage.getItem(tokenKey) || "";
}

function setStatus(message, tone = "neutral") {
  if (!statusNode) return;
  statusNode.textContent = message;
  statusNode.dataset.tone = tone;
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

function clean(value) {
  return escapeHtml(value || "-");
}

function formatPagePath(value) {
  const pagePath = String(value || "");

  try {
    const url = new URL(pagePath, "https://portfolio.local");
    if (url.pathname === "/" || url.pathname === "/index.html") return "Accueil";
  } catch {
    // Keep the recorded value when it cannot be interpreted as a URL path.
  }

  return pagePath || "-";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "Durée non mesurée";
  const minutes = Math.floor(value / 60);
  const remaining = Math.round(value % 60);
  return minutes ? `${minutes} min ${String(remaining).padStart(2, "0")} s` : `${remaining} s`;
}

function eventTime(event) {
  const value = new Date(event?.visited_at).getTime();
  return Number.isFinite(value) ? value : 0;
}

function createVisitSession(events) {
  const latestEvent = events[0];
  const firstEvent = events[events.length - 1];
  return {
    ...latestEvent,
    events,
    pageCount: events.length,
    startedAt: firstEvent.visited_at
  };
}

function getVisitSessions(events) {
  const eventsByIp = new Map();

  for (const event of events || []) {
    if (event.event_type === "leave" || !event.ip_hash) continue;
    const visitorEvents = eventsByIp.get(event.ip_hash) || [];
    visitorEvents.push(event);
    eventsByIp.set(event.ip_hash, visitorEvents);
  }

  const sessions = [];
  for (const visitorEvents of eventsByIp.values()) {
    const pages = [...visitorEvents].sort((a, b) => eventTime(b) - eventTime(a));
    let currentSession = [];

    for (const page of pages) {
      const previousPage = currentSession[currentSession.length - 1];
      if (previousPage && eventTime(previousPage) - eventTime(page) > VISIT_GAP_MS) {
        sessions.push(createVisitSession(currentSession));
        currentSession = [];
      }
      currentSession.push(page);
    }

    if (currentSession.length) sessions.push(createVisitSession(currentSession));
  }

  return sessions.sort((a, b) => eventTime(b) - eventTime(a));
}

function formatPageCount(count) {
  return `${count} ${count === 1 ? "page visitée" : "pages visitées"}`;
}

function isApartmentPage(event) {
  try {
    return new URL(event.page_path || "", "https://portfolio.local").pathname.startsWith("/appartement/");
  } catch {
    return String(event.page_path || "").startsWith("/appartement/");
  }
}

function getApartmentVisitors(data) {
  const events = journeysByIp.size
    ? [...journeysByIp.values()].flat()
    : [...(data.latestEvents || [])];
  const leavesBySession = new Map(events
    .filter((event) => event.event_type === "leave" && event.page_session_id)
    .map((event) => [event.page_session_id, event]));
  const visitors = new Map();

  for (const event of events) {
    if (event.event_type === "leave" || !event.ip_hash || !isApartmentPage(event)) continue;
    const visitor = visitors.get(event.ip_hash) || {
      ...event,
      pages: [],
      durationSeconds: 0,
      activeCount: 0,
      unmeasuredCount: 0,
      lastSeenAt: eventTime(event)
    };
    const leave = event.page_session_id ? leavesBySession.get(event.page_session_id) : null;
    visitor.pages.push(event);
    if (leave && leave.duration_seconds != null && Number.isFinite(Number(leave.duration_seconds))) {
      visitor.durationSeconds += Math.max(0, Number(leave.duration_seconds));
    } else if (Date.now() - eventTime(event) <= VISIT_GAP_MS) {
      visitor.activeCount += 1;
      visitor.durationSeconds += Math.max(0, Math.round((Date.now() - eventTime(event)) / 1000));
    } else {
      visitor.unmeasuredCount += 1;
    }
    visitor.lastSeenAt = Math.max(visitor.lastSeenAt, eventTime(event));
    if (eventTime(event) >= eventTime(visitor)) Object.assign(visitor, event);
    visitors.set(event.ip_hash, visitor);
  }

  return [...visitors.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

function renderApartmentVisitors(data) {
  if (!apartmentTableBody) return;
  const visitors = getApartmentVisitors(data);
  apartmentTableBody.innerHTML = visitors.length ? visitors.map((visitor) => {
    const durationLabels = [
      visitor.activeCount ? `${visitor.activeCount} en cours` : "",
      visitor.unmeasuredCount ? `${visitor.unmeasuredCount} durée incomplète` : ""
    ].filter(Boolean).join(" · ");
    const duration = visitor.pages.length === visitor.unmeasuredCount && !visitor.activeCount
      ? "Durée inconnue"
      : `${formatDuration(visitor.durationSeconds)}${durationLabels ? ` · ${durationLabels}` : ""}`;
    return `<tr>
      <td>${clean(visitor.location_label)}</td>
      <td>${escapeHtml(visitor.ip_address || visitor.ip_masked || "-")}</td>
      <td>${visitor.pages.length}</td>
      <td>${clean(visitor.device_type)}</td>
      <td>${clean(visitor.browser)}</td>
      <td>${clean(formatPagePath(visitor.page_path))}</td>
      <td>${escapeHtml(duration)}</td>
      <td>${formatDate(new Date(visitor.lastSeenAt).toISOString())}</td>
    </tr>`;
  }).join("") : '<tr><td colspan="8">Aucune visite Appartement enregistrée.</td></tr>';
}

function renderJourney(ipHash) {
  if (journeysLoading && !journeysByIp.has(ipHash)) {
    return "<span>Chargement du parcours…</span>";
  }

  const events = [...(journeysByIp.get(ipHash) || [])];
  const leaves = new Map(events.filter((event) => event.event_type === "leave" && event.page_session_id).map((event) => [event.page_session_id, event]));
  const sessions = getVisitSessions(events);
  if (!sessions.length) return "<span>Pas encore de parcours enregistré</span>";

  return `<div class="admin-journey">${sessions.map((session, index) => {
    const label = index === 0 ? "Visite la plus récente" : "Nouvelle visite";
    return `<section class="admin-journey-session${index ? " admin-journey-session--separated" : ""}">
      <div class="admin-journey-session__break"><span>${label}</span><time>${formatDate(session.startedAt)}</time></div>
      <ol>${session.events.map((event) => {
        const leave = event.page_session_id ? leaves.get(event.page_session_id) : null;
        return `<li><span>${clean(formatPagePath(event.page_path))}</span><small>${formatDate(event.visited_at)} · ${formatDuration(leave?.duration_seconds)}</small></li>`;
      }).join("")}</ol>
    </section>`;
  }).join("")}</div>`;
}

function getLatestVisitors(data) {
  const visitors = new Map();
  for (const event of data.latestEvents || []) {
    if (event.event_type === "leave" || !event.ip_hash || visitors.has(event.ip_hash)) continue;
    visitors.set(event.ip_hash, event);
  }
  return [...visitors.values()];
}

async function loadJourneys(data, showStatus = true) {
  const requestId = ++journeyRequestId;
  const token = getToken();

  journeysLoading = true;
  if (showStatus) setStatus("Chargement des parcours…", "neutral");
  renderRows(data);

  try {
    const response = await fetch("/api/admin-visits?includeJourneys=true&allEvents=true", {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) throw new Error("Impossible de charger les parcours.");
    const journeyData = await response.json();
    const journeys = new Map();
    for (const event of journeyData.latestEvents || []) {
      if (!event.ip_hash) continue;
      const events = journeys.get(event.ip_hash) || [];
      events.push(event);
      journeys.set(event.ip_hash, events);
    }

    if (requestId !== journeyRequestId) return;
    journeysByIp = journeys;
    journeysLoading = false;
    if (latestVisitsExpanded) renderRows(latestDashboardData || data);
    setStatus("Parcours affichés. Les durées sont mesurées pour les nouvelles visites.", "success");
  } catch (error) {
    if (requestId !== journeyRequestId) return;
    journeysLoading = false;
    if (latestVisitsExpanded) renderRows(latestDashboardData || data);
    setStatus("Impossible de charger les parcours.", "error");
    throw error;
  }
}

async function toggleLatestVisits() {
  if (!latestDashboardData) return;

  latestVisitsExpanded = !latestVisitsExpanded;
  if (!latestVisitsExpanded) {
    journeyRequestId += 1;
    journeysLoading = false;
    renderRows(latestDashboardData);
    setStatus("Tableau à jour.", "success");
    return;
  }

  await loadJourneys(latestDashboardData);
}

function renderDesignParadeVisits(data) {
  const target = document.querySelector("[data-admin-design-parade]");
  if (!target) return;

  const leaves = new Map([...journeysByIp.values()].flat()
    .filter(event => event.event_type === "leave" && event.page_session_id)
    .map(event => [event.page_session_id, event]));
  const visits = (data.latestEvents || []).filter(event => {
    if (event.event_type === "leave") return false;
    try {
      const url = new URL(event.page_path || "", "https://portfolio.local");
      return /^\/design-parade-2027(?:\.html|\/)?$/.test(url.pathname)
        || ((url.pathname === "/" || url.pathname === "/index.html")
          && url.searchParams.get("visite") === "design-parade");
    } catch {
      return false;
    }
  }).sort((a, b) => eventTime(b) - eventTime(a));

  target.innerHTML = visits.map(event => {
    const leave = leaves.get(event.page_session_id);
    const metadata = [
      ["Langue", event.language], ["Fuseau horaire", event.timezone],
      ["Écran", event.screen_size], ["Provenance", event.referrer],
      ["Agent utilisateur", event.user_agent]
    ].filter(([, value]) => value);
    return `<tr data-design-parade-visit>
      <td>${formatDate(event.visited_at)}</td>
      <td>${escapeHtml(event.ip_address || event.ip_masked || "-")}</td>
      <td>${clean(event.location_label)}</td>
      <td>${clean(event.device_type)}</td>
      <td>${clean(event.browser)}</td>
      <td>${clean(event.page_title)}<br>${clean(formatPagePath(event.page_path))}</td>
      <td>${clean(formatDuration(leave?.duration_seconds))}</td>
      <td>${metadata.length ? `<details><summary>Informations</summary><dl>${metadata.map(([label, value]) => `<dt>${label}</dt><dd>${clean(value)}</dd>`).join("")}</dl></details>` : "-"}</td>
    </tr>`;
  }).join("") || '<tr><td colspan="8">Aucune visite Design Parade 2027 ou via le lien dédié enregistrée.</td></tr>';
}

function renderRows(data) {
  renderDesignParadeVisits(data);
  totalVisitorsNode.textContent = String(data.totalVisitors || 0);
  totalVisitsNode.textContent = String(data.totalVisits || 0);
  updatedAtNode.textContent = formatDate(data.generatedAt);
  renderApartmentVisitors(data);

  tableBody.innerHTML = (data.visitors || [])
    .map((visitor) => {
      const ip = escapeHtml(visitor.ip_address || visitor.ip_masked || "-");
      return `
        <tr>
          <td>${clean(visitor.location_label)}</td>
          <td>${ip}</td>
          <td>${visitor.visit_count || 0}</td>
          <td>${clean(visitor.device_type)}</td>
          <td>${clean(visitor.browser)}</td>
          <td>${clean(formatPagePath(visitor.last_page_path))}</td>
          <td>${formatDate(visitor.last_seen)}</td>
        </tr>
      `;
    })
    .join("");

  const eventsTable = eventsBody.closest("table");
  const pageHeading = eventsTable.querySelector("thead th:last-child");
  pageHeading.innerHTML = `<button type="button" class="admin-journey-toggle" data-admin-latest-toggle>${latestVisitsExpanded ? "Pages visitées" : "Pages"}</button>`;
  const eventRows = latestVisitsExpanded ? getLatestVisitors(data) : getVisitSessions(data.latestEvents);
  eventsBody.innerHTML = eventRows
    .map((event) => `
        <tr>
          <td>${formatDate(latestVisitsExpanded ? event.visited_at : event.startedAt)}</td>
          <td>${clean(event.location_label)}</td>
          <td>${escapeHtml(event.ip_address || event.ip_masked || "-")}</td>
          <td>${clean(event.device_type)}</td>
          <td class="admin-journey-cell">${latestVisitsExpanded ? renderJourney(event.ip_hash) : formatPageCount(event.pageCount)}</td>
        </tr>
      `
    )
    .join("");
  eventsTable.querySelector("[data-admin-latest-toggle]")?.addEventListener("click", () => {
    toggleLatestVisits().catch(() => {});
  });
}

async function loadDashboard() {
  const token = getToken();
  if (!token) return;
  const requestId = ++dashboardRequestId;

  setStatus("Actualisation des visites...", "neutral");

  const response = await fetch("/api/admin-visits?allEvents=true", {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (!response.ok) {
    if (response.status === 401) {
      sessionStorage.removeItem(tokenKey);
      dashboard.hidden = true;
      loginForm.hidden = false;
      setStatus("Token admin invalide.", "error");
      return;
    }

    throw new Error("Impossible de charger les visites.");
  }

  const data = await response.json();
  if (requestId !== dashboardRequestId) return;
  latestDashboardData = data;
  loginForm.hidden = true;
  dashboard.hidden = false;
  renderRows(data);
  if (latestVisitsExpanded) {
    await loadJourneys(data, false);
  } else {
    setStatus(`${getVisitSessions(data.latestEvents).length} visites affichées.`, "success");
  }
}

function startAutoRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = window.setInterval(() => {
    loadDashboard().catch(() => setStatus("Actualisation impossible pour le moment.", "error"));
  }, 15000);
}

loginForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const token = tokenInput.value.trim();
  if (!token) return;

  sessionStorage.setItem(tokenKey, token);
  loadDashboard()
    .then(startAutoRefresh)
    .catch(() => setStatus("Connexion impossible pour le moment.", "error"));
});

logoutButton?.addEventListener("click", () => {
  sessionStorage.removeItem(tokenKey);
  clearInterval(refreshTimer);
  dashboardRequestId += 1;
  journeyRequestId += 1;
  latestDashboardData = null;
  latestVisitsExpanded = true;
  journeysByIp = new Map();
  journeysLoading = false;
  dashboard.hidden = true;
  loginForm.hidden = false;
  setStatus("Session admin fermée.", "neutral");
});

refreshButton?.addEventListener("click", () => {
  loadDashboard().catch(() => setStatus("Actualisation impossible pour le moment.", "error"));
});

if (getToken()) {
  loadDashboard()
    .then(startAutoRefresh)
    .catch(() => setStatus("Connexion impossible pour le moment.", "error"));
}
