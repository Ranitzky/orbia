import { bindQuicklinkDrag } from "./quicklink-drag";
import { $, $$, escapeHTML, icon } from "./dom";
import { preference, readPreference } from "./storage";
import { linkTargets } from "./preferences";
import { t } from "./language";
import { ApiError, api } from "./api";
import { type Quicklink, queryPlaceholder } from "./quicklinks";

interface Group { id: string; name: string; color: string; links: Quicklink[] }
interface Page { id: string; name: string; groups: Group[] }
interface Dashboard { revision: number; pages: Page[] }

let dashboard: Dashboard;
let pageID = readPreference("page", "home");
let editing = false;
let quick = "";
let saving = false;
let queryLink: Quicklink | undefined;
const quickStatus = $("#quick-status");
const queryForm = $<HTMLFormElement>("#quick-query-form");
const queryInput = $<HTMLInputElement>("#quick-query");

export const dashboardPages = () => dashboard.pages;
export const isEditing = () => editing;
export const isSaving = () => saving;
export function clearQuickInput() {
  if (!quick && !queryLink) return;
  const returnFocus = queryLink && queryForm.contains(document.activeElement) ? quicklinkElement(queryLink) : null;
  quick = "";
  queryLink = undefined;
  renderQuick();
  returnFocus?.focus({ preventScroll: true });
}

export function activePage(d = dashboard) {
  return d.pages.find((p) => p.id === pageID) || d.pages[0];
}
export function allLinks() {
  return activePage().groups.flatMap((g) => g.links);
}
function quickMatches() {
  return allLinks().filter((l) => l.code.startsWith(quick));
}
function chosenQuicklink(matches: Quicklink[]) {
  return matches.find(link => link.code === quick) ?? (matches.length === 1 ? matches[0] : undefined);
}
function quicklinkElement(link: Quicklink) {
  return document.querySelector<HTMLElement>(`.quicklink[data-link="${CSS.escape(link.id)}"]`);
}
function launchQuicklink(link: Quicklink) {
  clearQuickInput();
  quicklinkElement(link)?.click();
}

export function openQuicklinkQuery(id: string) {
  const link = allLinks().find(link => link.id === id);
  if (!link || !link.url.includes(queryPlaceholder)) return;
  quick = "";
  queryLink = link;
  $("#quick-query-code").textContent = link.code;
  queryInput.value = "";
  queryInput.placeholder = link.name;
  queryInput.setAttribute("aria-label", t("dashboard.quicklinkQueryLabel", { name: link.name }));
  renderQuick();
  queryInput.focus();
}

queryForm.addEventListener("submit", event => {
  event.preventDefault();
  const value = queryInput.value.trim();
  if (!queryLink || !value) return;
  const destination = document.createElement("a");
  destination.href = queryLink.url.replace(queryPlaceholder, encodeURIComponent(value));
  destination.target = linkTargets["dashboard-target"];
  destination.rel = "noopener";
  if (destination.target === "_self") $("#main").focus({ preventScroll: true });
  clearQuickInput();
  destination.click();
});

queryInput.addEventListener("beforeinput", event => {
  if (event.data === " " && !event.isComposing && queryInput.selectionStart === 0) {
    event.preventDefault();
  }
});

queryForm.addEventListener("keydown", event => {
  if (event.key !== "Escape" || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  clearQuickInput();
});
$("#cancel-quick-query").addEventListener("click", clearQuickInput);

export function setPage(id: string) {
  clearQuickInput();
  pageID = id;
  preference("page", id);
  renderDashboard();
}

export async function loadDashboard() {
  dashboard = await api<Dashboard>("/api/orbia/dashboard");
  if (!dashboard.pages.some((p) => p.id === pageID))
    pageID = dashboard.pages[0].id;
}
export async function changeDashboard(change: (dashboard: Dashboard) => void) {
  if (saving) throw new Error(t("errors.saveInProgress"));
  const candidate = structuredClone(dashboard);
  change(candidate);
  saving = true;
  try {
    dashboard = await api<Dashboard>("/api/orbia/dashboard", {
      method: "PUT",
      body: JSON.stringify(candidate),
    });
    renderDashboard();
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      await loadDashboard();
      renderDashboard();
    }
    throw error;
  } finally {
    saving = false;
  }
}
const dashboardGrid = $("#groups");
dashboardGrid.addEventListener("click", event => {
  if (editing || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element) || !event.target.closest('a.quicklink[target="_self"]')) return;
  // Leave the dashboard with a neutral focus target for browser history restores.
  $("#main").focus({ preventScroll: true });
  clearQuickInput();
});

function updateDashboardFade() {
  const remaining = dashboardGrid.scrollHeight - dashboardGrid.clientHeight - dashboardGrid.scrollTop;
  dashboardGrid.classList.toggle("has-more-below", remaining > 1);
}
const dashboardResize = new ResizeObserver(updateDashboardFade);
dashboardGrid.addEventListener("scroll", updateDashboardFade, { passive: true });

function trackGroupGlow(card: HTMLElement) {
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  function reset() {
    card.removeAttribute("data-glow-tracking");
    card.style.removeProperty("--group-pointer-x");
    card.style.removeProperty("--group-pointer-y");
    card.style.removeProperty("--group-pointer-spread");
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse" || !motion.matches) return;
    const rect = card.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return reset();
    card.setAttribute("data-glow-tracking", "");
    card.style.setProperty("--group-pointer-x", `${x * 100}%`);
    card.style.setProperty("--group-pointer-y", `${y * 100}%`);
    // Keep the glow visible along the border as the pointer moves toward the middle.
    const spread = Math.min(event.clientY - rect.top, rect.bottom - event.clientY);
    card.style.setProperty("--group-pointer-spread", `${spread}px`);
  }
  card.addEventListener("pointerenter", move);
  card.addEventListener("pointermove", move);
  card.addEventListener("pointerleave", reset);
  card.addEventListener("pointercancel", reset);
}

function quicklinkMarkup(link: Quicklink) {
  const dynamic = link.url.includes(queryPlaceholder);
  const attributes = `class="quicklink" data-link="${escapeHTML(link.id)}" ${editing ? `draggable="false" aria-label="${escapeHTML(t("common.editNamedItem", {name: link.name}))}"` : ""}`;
  const content = `<span class="quick-code">${escapeHTML(link.code)}</span><span class="quick-name">${escapeHTML(link.name)}</span>${icon(editing ? "edit" : "arrow")}`;
  if (dynamic) return `<button type="button" ${attributes} data-quicklink-query>${content}</button>`;
  return `<a ${attributes} target="${linkTargets["dashboard-target"]}" rel="noopener" href="${escapeHTML(link.url)}">${content}</a>`;
}

export function renderDashboard() {
  const page = activePage();
  $("#page-tabs").innerHTML = dashboard.pages
    .map(
      (p, i) =>
        `<button class="page-tab" role="tab" id="page-${escapeHTML(p.id)}" aria-selected="${p.id === page.id}" tabindex="${p.id === page.id ? 0 : -1}" data-page="${escapeHTML(p.id)}"><span>${String(i + 1).padStart(2, "0")}</span>${escapeHTML(p.name)}</button>`,
    )
    .join("");
  dashboardGrid.innerHTML = page.groups.length
    ? page.groups
        .map(
          (g) =>
            `<section class="group-card" data-group="${escapeHTML(g.id)}" style="--group-color:${escapeHTML(g.color)}" aria-label="${escapeHTML(g.name)}"><div class="group-heading"><h2>${escapeHTML(g.name)}<span>//</span></h2>${editing ? `<button class="icon-button" data-edit-group="${escapeHTML(g.id)}" aria-label="${escapeHTML(t("dashboard.editNamedGroup", {name: g.name}))}">${icon("settings")}</button>` : ""}</div><div class="quicklinks">${g.links.map(quicklinkMarkup).join("")}${!g.links.length && !editing ? `<p class="empty-group">${t("dashboard.emptyGroup")}</p>` : ""}</div>${editing ? `<button class="group-add" data-add-to="${escapeHTML(g.id)}">${t("dashboard.addQuicklinkToGroup")}</button>` : ""}</section>`,
        )
        .join("")
    : `<div class="empty-state">${icon("grid")}<p>${t("dashboard.emptyPage")}</p><button class="button" data-action="new-group">${t("dashboard.addFirstGroup")}</button></div>`;
  $("#edit-bar").hidden = !editing;
  $("#dashboard-toolbar").hidden =
    dashboard.pages.length === 1 && !editing;
  dashboardResize.disconnect();
  dashboardResize.observe(dashboardGrid);
  for (const card of dashboardGrid.children) {
    dashboardResize.observe(card);
    if (card instanceof HTMLElement && page.groups.length) trackGroupGlow(card);
  }
  renderQuick();
}
function renderQuick() {
  const matches = queryLink ? [queryLink] : quickMatches(),
    ids = new Set(matches.map((l) => l.id));
  const isMatching = !!quick || !!queryLink;
  $$(".quicklink").forEach((link) => {
    link.classList.toggle(
      "dimmed",
      isMatching && !ids.has(link.dataset.link ?? ""),
    );
    link.classList.toggle(
      "matched",
      isMatching && ids.has(link.dataset.link ?? ""),
    );
  });
  const el = quickStatus;
  el.hidden = !!queryLink;
  queryForm.hidden = !queryLink;
  if (!quick) {
    el.replaceChildren();
    return;
  }
  const chosen = chosenQuicklink(matches);
  const preview = chosen?.url.includes(queryPlaceholder)
    ? t("dashboard.quicklinkQueryLabel", { name: chosen.name })
    : chosen?.url;
  el.innerHTML = `<span class="query-display">${escapeHTML(quick)}</span><div class="quick-preview">${chosen ? `${escapeHTML(chosen.name)}<span>${escapeHTML(preview)}</span>` : `${matches.length ? t("dashboard.matchingQuicklinks", {count: matches.length}) : t("dashboard.noMatchingCode")}<span>${matches.length ? t("dashboard.narrowCodeSearch") : t("dashboard.clearCodeSearch")}</span>`}</div>${chosen ? `<kbd>${t("dashboard.openQuicklink")}</kbd>` : "<kbd>esc</kbd>"}`;
}

bindQuicklinkDrag(dashboardGrid, () => editing && !saving, (fromID, toID, linkID, beforeID) =>
  changeDashboard(candidate => {
    const groups = activePage(candidate).groups;
    const from = groups.find(g => g.id === fromID);
    const to = groups.find(g => g.id === toID);
    if (!from || !to) return;
    const sourceIndex = from.links.findIndex(link => link.id === linkID);
    if (sourceIndex < 0) return;
    const [link] = from.links.splice(sourceIndex, 1);
    const destination = to.links.findIndex(link => link.id === beforeID);
    to.links.splice(destination < 0 ? to.links.length : destination, 0, link);
  }),
);

export function toggleDashboardEditing() {
  clearQuickInput();
  editing = !editing;
}
$("#page-tabs").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const pages = dashboard.pages,
    index = pages.findIndex((p) => p.id === pageID);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? pages.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + pages.length) %
          pages.length;
  setPage(pages[next].id);
  $$(".page-tab")[next]?.focus();
});

export function dashboardKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    clearQuickInput();
    return;
  }
  if (event.key === "Backspace" && quick) {
    event.preventDefault();
    quick = quick.slice(0, -1);
    renderQuick();
    return;
  }
  if (event.key === "Enter" && quick && !editing) {
    event.preventDefault();
    const target = chosenQuicklink(quickMatches());
    if (target) launchQuicklink(target);
    return;
  }
  if (!editing && quick && (event.key === " " || event.key === "-")) {
    const code = event.key === "-" ? `${quick}-` : quick;
    const target = quickMatches().find(link => link.code === code && link.url.includes(queryPlaceholder));
    if (target) {
      event.preventDefault();
      launchQuicklink(target);
    }
    return;
  }
  if (!quick && /^[1-9]$/.test(event.key)) {
    const page = dashboard.pages[Number(event.key) - 1];
    if (page) {
      event.preventDefault();
      setPage(page.id);
    }
    return;
  }
  if (/^[a-z0-9]$/i.test(event.key) && !editing) {
    event.preventDefault();
    if (quick.length < 3 || quickMatches().some(link => link.code.length > quick.length)) {
      quick += event.key.toUpperCase();
      const matches = quickMatches();
      const target = matches.length === 1 && matches[0];
      if (target && target.code === quick) launchQuicklink(target);
      else renderQuick();
    }
  }
}
