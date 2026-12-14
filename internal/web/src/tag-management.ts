import { api, errorText } from "./api";
import { type Results, normalizeTag } from "./bookmark-data";
import { updateBookmarkTagFilter } from "./bookmarks";
import { $, openDialog, toast } from "./dom";
import { t } from "./language";
import { updatePanelTagFilter } from "./search";

type ManagedTag = { id: number; name: string };
const dialog = $<HTMLDialogElement>("#tag-dialog");
const source = $<HTMLSelectElement>("#tag-source");
const target = $<HTMLInputElement>("#tag-target");
const submit = $<HTMLButtonElement>("#tag-submit");
const error = $("#tag-error");
let tags = new Map<string, ManagedTag>();
let loading: AbortController | undefined;
let changing = false;

function updateChange() {
  const name = normalizeTag(target.value);
  const merge = name !== source.value && tags.has(name);
  submit.textContent = t(merge ? "tags.merge" : "tags.rename");
  submit.disabled = changing || !source.value || !name || name === source.value;
  $("#tag-change-hint").textContent = merge
    ? t("tags.mergeHint", { source: source.value, name })
    : tags.size ? t("tags.renameHint") : "";
  return { name, merge };
}

export async function openTagManagement() {
  if (changing) return;
  loading?.abort();
  const request = new AbortController();
  loading = request;
  tags.clear();
  source.replaceChildren(new Option(t("search.loading"), ""));
  source.disabled = target.disabled = true;
  target.value = "";
  error.textContent = "";
  updateChange();
  openDialog("#tag-dialog");
  try {
    const all: ManagedTag[] = [];
    const limit = 5000;
    while (true) {
      const page = await api<Results<ManagedTag>>(`/api/tags/?limit=${limit}&offset=${all.length}`, { signal: request.signal });
      all.push(...page.results);
      if (all.length >= page.count || !page.results.length) break;
    }
    if (request.signal.aborted) return;
    tags = new Map(all.map(tag => [tag.name, tag]));
    source.replaceChildren(new Option(t(all.length ? "tags.choose" : "tags.empty"), ""));
    const suggestions = document.createDocumentFragment();
    for (const tag of all) {
      source.add(new Option(`#${tag.name}`, tag.name));
      suggestions.append(new Option(tag.name));
    }
    $("#tag-targets").replaceChildren(suggestions);
    source.disabled = target.disabled = !all.length;
    updateChange();
    if (all.length) source.focus();
  } catch (reason) {
    if (!request.signal.aborted) {
      source.replaceChildren(new Option(t("search.loadFailed"), ""));
      error.textContent = errorText(reason);
    }
  }
}

dialog.addEventListener("close", () => {
  if (!dialog.open) loading?.abort();
});
source.addEventListener("change", updateChange);
target.addEventListener("input", updateChange);
$<HTMLFormElement>("#tag-form").addEventListener("submit", async event => {
  event.preventDefault();
  const { name, merge } = updateChange();
  const tag = tags.get(source.value);
  if (submit.disabled || !tag) return;
  if (/[#,]/u.test(name) || Array.from(name).length > 64) {
    error.textContent = t("tags.invalidName");
    return;
  }
  changing = source.disabled = target.disabled = submit.disabled = true;
  error.textContent = "";
  try {
    const change = await api<{ source: string; name: string }>("/api/orbia/tag-change", {
      method: "POST",
      body: JSON.stringify({ id: tag.id, source: tag.name, name, merge }),
    });
    dialog.close();
    updateBookmarkTagFilter(change.source, change.name);
    updatePanelTagFilter(change.source, change.name);
    toast(t(merge ? "tags.merged" : "tags.renamed", change));
  } catch (reason) {
    error.textContent = errorText(reason);
  } finally {
    changing = source.disabled = target.disabled = false;
    updateChange();
  }
});
