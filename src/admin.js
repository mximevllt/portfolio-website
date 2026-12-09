const loginForm = document.querySelector("[data-admin-login]");
const tokenInput = document.querySelector("[data-admin-token]");
const logoutButton = document.querySelector("[data-admin-logout]");
const refreshButton = document.querySelector("[data-admin-refresh]");
const statusNode = document.querySelector("[data-admin-status]");
const dashboard = document.querySelector("[data-admin-dashboard]");
const tableBody = document.querySelector("[data-admin-visitors]");
const apartmentTableBodies = {
  vente: document.querySelector("[data-admin-vente-visitors]"),
  journalistes: document.querySelector("[data-admin-journalistes-visitors]"),
  foncia: document.querySelector("[data-admin-foncia-visitors]"),
  location: document.querySelector("[data-admin-location-visitors]")
};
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
const VISIT_HISTORY_CUTOFF = Date.parse("2026-12-04T12:16:13Z");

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

function formatLocation(row) {
  const swiss = String(row.country || "").toUpperCase() === "CH";
  return `${swiss ? "🇨🇭 " : ""}${clean(row.location_label)}`;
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

function isAfterHistoryCutoff(event) { return eventTime(event) >= VISIT_HISTORY_CUTOFF; }

function eventPath(event) {
  try { return new URL(event.page_path || "", "https://portfolio.local").pathname.toLowerCase(); }
  catch { return ""; }
}
function apartmentKind(event) {
  const path = eventPath(event);
  if (/^\/projet-saint-louis\/?$/.test(path)) return "journalistes";
  if (/^\/appartement-saint-louis(?:\/|$)/.test(path)) return "foncia";
  if (/^\/appartement(?:-|\/)vente(?:\.html|\/|$)/.test(path)) return "vente";
  if (/^\/appartement(?:-|\/)location(?:\.html|\/|$)/.test(path)) return "location";
  return "";
}
function isPortfolioPage(event) {
  const path = eventPath(event);
  return /^\/(?:index|perchee|villa-noailles|pralong|duplex-pralong|alta|rolex|agora|gasqui|batiment-s|clocher-saint-louis)?(?:\.html)?\/?$/.test(path);
}

function getApartmentVisitors(data, kind) {
  const events = journeysByIp.size
    ? [...journeysByIp.values()].flat()
    : [...(data.latestEvents || [])];
  const leavesBySession = new Map(events
    .filter((event) => event.event_type === "leave" && event.page_session_id)
    .map((event) => [event.page_session_id, event]));
  const visitors = new Map();

  for (const event of events) {
    if (event.event_type === "leave" || !event.ip_hash || apartmentKind(event) !== kind || !isAfterHistoryCutoff(event)) continue;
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

function renderApartmentVisitors(data, kind) {
  const apartmentTableBody = apartmentTableBodies[kind];
  if (!apartmentTableBody) return;
  const visitors = getApartmentVisitors(data, kind);
  apartmentTableBody.innerHTML = visitors.length ? visitors.map((visitor) => {
    const durationLabels = [
      visitor.activeCount ? `${visitor.activeCount} en cours` : "",
      visitor.unmeasuredCount ? `${visitor.unmeasuredCount} durée incomplète` : ""
    ].filter(Boolean).join(" · ");
    const duration = visitor.pages.length === visitor.unmeasuredCount && !visitor.activeCount
      ? "Durée inconnue"
      : `${formatDuration(visitor.durationSeconds)}${durationLabels ? ` · ${durationLabels}` : ""}`;
    return `<tr>
      <td>${formatLocation(visitor)}</td>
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

  const events = [...(journeysByIp.get(ipHash) || [])].filter(event => isPortfolioPage(event) && (!isDesignVisit(event) || isAfterHistoryCutoff(event)));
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
    if (event.event_type === "leave" || !isAfterHistoryCutoff(event)) return false;
    return isDesignVisit(event);
  }).sort((a, b) => eventTime(b) - eventTime(a));

  const expandedDetails = new Set([...target.querySelectorAll("tr[data-event-key]")].filter(row => row.querySelector(".admin-detail-toggle[aria-expanded=true]")).map(row => row.dataset.eventKey));
  target.innerHTML = visits.map(event => {
    const leave = leaves.get(event.page_session_id);
    const metadata = [
      ["Langue", event.language], ["Fuseau horaire", event.timezone],
      ["Écran", event.screen_size], ["Provenance", event.referrer],
      ["Agent utilisateur", event.user_agent]
    ].filter(([, value]) => value);
    return `<tr data-design-parade-visit data-event-key="${escapeHtml(String(event.id || event.page_session_id || ""))}">
      <td>${formatDate(event.visited_at)}</td>
      <td>${escapeHtml(event.ip_address || event.ip_masked || "-")}</td>
      <td>${formatLocation(event)}</td>
      <td>${clean(event.device_type)}</td>
      <td>${clean(event.browser)}</td>
      <td>${clean(event.page_title)}<br>${clean(formatPagePath(event.page_path))}</td>
      <td>${clean(formatDuration(leave?.duration_seconds))}</td>
      <td>${metadata.length ? `<button class="admin-detail-toggle" type="button" aria-expanded="false">Informations <span aria-hidden="true">+</span></button><div class="admin-detail-content"><div><dl>${metadata.map(([label, value]) => `<dt>${label}</dt><dd>${clean(value)}</dd>`).join("")}</dl></div></div>` : "-"}</td>
    </tr>`;
  }).join("") || '<tr><td colspan="8">Aucune visite Design Parade 2027 ou via le lien dédié enregistrée.</td></tr>';
  for (const row of target.querySelectorAll("tr[data-event-key]")) {
    if (!expandedDetails.has(row.dataset.eventKey)) continue;
    row.querySelector(".admin-detail-toggle")?.setAttribute("aria-expanded", "true");
    row.querySelector(".admin-detail-content")?.classList.add("is-open");
  }
}

function renderRows(data) {
  updateNotifications(data);
  renderDesignParadeVisits(data);
  totalVisitorsNode.textContent = String(data.totalVisitors || 0);
  totalVisitsNode.textContent = String(data.totalVisits || 0);
  updatedAtNode.textContent = formatDate(data.generatedAt);
  for (const kind of Object.keys(apartmentTableBodies)) renderApartmentVisitors(data, kind);

  tableBody.innerHTML = (data.visitors || [])
    .filter(visitor => {
      const page = { page_path: visitor.last_page_path };
      return isAfterHistoryCutoff({ visited_at: visitor.last_seen }) || (!apartmentKind(page) && !isDesignVisit(page));
    })
    .map((visitor) => {
      const ip = escapeHtml(visitor.ip_address || visitor.ip_masked || "-");
      return `
        <tr>
          <td>${formatLocation(visitor)}</td>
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
  const portfolioData = { ...data, latestEvents: (data.latestEvents || []).filter(event => isPortfolioPage(event) && (!isDesignVisit(event) || isAfterHistoryCutoff(event))) };
  const eventRows = latestVisitsExpanded ? getLatestVisitors(portfolioData) : getVisitSessions(portfolioData.latestEvents);
  eventsBody.innerHTML = eventRows
    .map((event) => `
        <tr>
          <td>${formatDate(latestVisitsExpanded ? event.visited_at : event.startedAt)}</td>
          <td>${formatLocation(event)}</td>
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
      setStatus("Connectez-vous pour consulter les visites.", "neutral");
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

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const token = tokenInput.value.trim();
  if (!token) return;

  const response = await fetch("/api/admin-session", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) { setStatus("Token admin invalide.", "error"); return; }
  tokenInput.value = "";
  sessionStorage.removeItem(tokenKey);
  loadDashboard()
    .then(startAutoRefresh)
    .catch(() => setStatus("Connexion impossible pour le moment.", "error"));
});

logoutButton?.addEventListener("click", () => {
  fetch("/api/admin-session", { method: "DELETE" }).catch(() => {});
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

{
  loadDashboard()
    .then(startAutoRefresh)
    .catch(() => setStatus("Connexion impossible pour le moment.", "error"));
}

const adminAccordions = [...document.querySelectorAll('.admin-accordion')];
const seenPrefix = 'portfolio-admin-seen-';
function isDesignVisit(event) {
  try {
    const url = new URL(event.page_path || '', location.origin);
    return /^\/(?:design-parade-2027(?:\.html|\/)?|villa-noailles(?:\.html|\/)?|perchee(?:\.html|\/)?)$/.test(url.pathname)
      || ((url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.get('visite') === 'design-parade');
  } catch { return false; }
}
function sectionEvents(key, events) {
  return events.filter(event => event.event_type !== 'leave' && (
    key === 'design' ? isDesignVisit(event) && isAfterHistoryCutoff(event) : Object.hasOwn(apartmentTableBodies, key) ? apartmentKind(event) === key && isAfterHistoryCutoff(event) : key === 'portfolio' ? isPortfolioPage(event) && (!isDesignVisit(event) || isAfterHistoryCutoff(event)) : true));
}
function updateNotifications(data) {
  const events = data.latestEvents || [];
  for (const section of adminAccordions) {
    const key = seenPrefix + section.dataset.section;
    let lastSeen = Number(localStorage.getItem(key));
    if (!lastSeen || section.classList.contains('is-open')) {
      lastSeen = Date.now();
      localStorage.setItem(key, String(lastSeen));
    }
    const count = sectionEvents(section.dataset.section, events).filter(event => eventTime(event) > lastSeen).length;
    const badge = section.querySelector('.admin-badge');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.setAttribute('aria-label', `${count} nouvelles visites`);
  }
}
for (const section of adminAccordions) {
  section.querySelector(".admin-accordion-content").inert = true;
  section.querySelector('.admin-accordion-title').addEventListener('click', () => {
    const opening = !section.classList.contains('is-open');
    adminAccordions.forEach(other => {
      other.classList.remove('is-open', 'is-next');
      other.querySelector('.admin-accordion-content').inert = true;
      other.querySelector('.admin-accordion-title').setAttribute('aria-expanded', 'false');
    });
    if (opening) {
      section.classList.add('is-open');
      section.querySelector('.admin-accordion-content').inert = false;
      section.querySelector('.admin-accordion-title').setAttribute('aria-expanded', 'true');
      section.nextElementSibling?.classList.add('is-next');
      localStorage.setItem(seenPrefix + section.dataset.section, String(Date.now()));
      if (latestDashboardData) updateNotifications(latestDashboardData);
    }
  });
}
dashboard?.addEventListener('click', event => {
  const button = event.target.closest('.admin-detail-toggle');
  if (!button) return;
  const expanded = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!expanded));
  button.nextElementSibling.classList.toggle('is-open', !expanded);
});
