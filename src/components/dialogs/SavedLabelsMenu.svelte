<script lang="ts">
  import { locale, tr } from "$/utils/i18n";
  import { onMount, tick } from "svelte";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import SavedLabelsBrowser, { sizeText } from "$/components/designer-controls/SavedLabelsBrowser.svelte";
  import { ExportedLabelTemplateSchema, type ExportedLabelTemplate } from "$/types";
  import { LocalStoragePersistence } from "$/utils/persistence";
  import { Toasts } from "$/utils/toasts";
  import * as labelLibrary from "$/utils/label_library";
  import { usesLabelServer } from "$/utils/label_library";
  import { FileUtils } from "$/utils/file_utils";
  import * as fabric from "fabric";
  import { browserInfo, isStandaloneApp } from "$/utils/browser.svelte";
  import { z } from "zod";
  import AppModal from "$/components/basic/AppModal.svelte";
  import { appConfirm } from "$/stores/confirm";
  import { appConfig } from "$/stores/app";
  import { canvasToZpl } from "$/utils/zpl/zpl_export";

  interface Props {
    onRequestLabelTemplate: () => ExportedLabelTemplate;
    onLoadRequested: (label: ExportedLabelTemplate) => void;
    onClose?: () => void;
    onSave?: () => void;
    canvas: fabric.Canvas;
    csvEnabled: boolean;
    hasUnsavedChanges: boolean;
  }

  let { onRequestLabelTemplate, onLoadRequested, canvas, csvEnabled, onClose, onSave, hasUnsavedChanges }: Props =
    $props();

  let savedLabels = $state<ExportedLabelTemplate[]>([]);
  let selectedId = $state<string>();
  let selectedIndex = $derived(savedLabels.findIndex((l) => l.id === selectedId));
  let busy = $state<boolean>(false);
  let title = $state<string>("");
  let tagsInput = $state<string>("");

  const parseTags = (raw: string): string[] => {
    const seen: string[] = [];
    const result: string[] = [];
    for (const part of raw.split(",")) {
      const tag = part.trim();
      if (!tag) {
        continue;
      }
      const key = tag.toLocaleLowerCase(lang);
      if (seen.includes(key)) {
        continue;
      }
      seen.push(key);
      result.push(tag);
      if (result.length >= 20) {
        break;
      }
    }
    return result;
  };
  let usedSpace = $state<number>(0);
  let customDefaultTemplate = $state<boolean>(LocalStoragePersistence.hasCustomDefaultTemplate());
  let isStandalone = isStandaloneApp();
  let modalRef: AppModal;
  let query = $state<string>("");
  let loading = $state<boolean>(true);
  let loadError = $state<string>();
  let bodyEl = $state<HTMLElement>();
  let searchEl = $state<HTMLInputElement>();
  let lang = $derived($locale.replace("_", "-"));
  let visibleLabels = $derived.by(() => {
    const text = query.trim().toLocaleLowerCase(lang);
    // "30x12", "30 x 12" and "30 × 12" all find the same size
    const squash = (v: string) => v.replace(/\s/g, "").replaceAll("×", "x");

    return text === ""
      ? savedLabels
      : savedLabels.filter(
          (l) =>
            (l.title ?? "").toLocaleLowerCase(lang).includes(text) ||
            (l.tags ?? []).some((tag) => tag.toLocaleLowerCase(lang).includes(text)) ||
            squash(sizeText(l.label, lang)).includes(squash(text)),
        );
  });
  let selectedLabel = $derived(savedLabels[selectedIndex]);
  let sortMode = $derived($appConfig.savedLabelsSortMode ?? "date_asc");

  const sortAndAssign = (labels: ExportedLabelTemplate[]) => {
    if (sortMode === "title_asc") {
      savedLabels = [...labels].sort((a, b) => (a.title ?? "").localeCompare(b.title ?? ""));
    } else if (sortMode === "title_desc") {
      savedLabels = [...labels].sort((a, b) => (b.title ?? "").localeCompare(a.title ?? ""));
    } else if (sortMode === "date_asc") {
      savedLabels = [...labels].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    } else {
      savedLabels = [...labels].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
    }
  };

  const onSortChanged = (e: Event) => {
    $appConfig.savedLabelsSortMode = (e.currentTarget as HTMLSelectElement).value as typeof sortMode;

    sortAndAssign(savedLabels);
    selectedId = undefined;
    title = "";
    tagsInput = "";
  };

  const calcUsedSpace = () => {
    usedSpace = LocalStoragePersistence.usedSpace();
  };

  const onLabelSelected = (id: string) => {
    selectedId = id;
    const found = savedLabels.find((l) => l.id === id);
    title = found?.title ?? "";
    tagsInput = (found?.tags ?? []).join(", ");
  };

  const showError = (e: unknown, prefix: string) => {
    if (e instanceof z.ZodError) {
      Toasts.zodErrors(e, prefix);
    } else {
      Toasts.error(e);
    }
  };

  /** Run one storage request at a time, so a double click cannot save twice */
  const runBusy = async (action: () => Promise<void>, errorPrefix: string) => {
    if (busy) {
      return;
    }

    busy = true;

    try {
      await action();
    } catch (e) {
      showError(e, errorPrefix);
    } finally {
      busy = false;
      calcUsedSpace();
    }
  };

  const reload = async () => {
    sortAndAssign(await labelLibrary.load());
    loadError = undefined;
  };

  const initialLoad = () =>
    runBusy(async () => {
      loading = true;
      loadError = undefined;

      try {
        await reload();
      } catch (e) {
        loadError = e instanceof Error ? e.message : String(e);
        throw e;
      } finally {
        loading = false;
      }
    }, "Labels load error:");

  const scrollToLabel = async (id: string) => {
    await tick();
    const index = visibleLabels.findIndex((l) => l.id === id);
    bodyEl?.querySelectorAll(".tile")[index]?.scrollIntoView({ block: "nearest" });
  };

  const onLabelExport = (id: string) => {
    try {
      FileUtils.saveLabelAsJson(savedLabels.find((l) => l.id === id)!);
    } catch (e) {
      Toasts.zodErrors(e, "Canvas save error:");
    }
  };

  const onLabelDelete = async (id: string) => {
    try {
      await labelLibrary.remove(id);
    } catch (e) {
      showError(e, "Label delete error:");
      return;
    }

    sortAndAssign(savedLabels.filter((l) => l.id !== id));
    if (selectedId === id) {
      selectedId = undefined;
      title = "";
      tagsInput = "";
    }
    calcUsedSpace();
  };

  const onSaveReplaceClicked = () =>
    runBusy(async () => {
      const id = selectedId;

      if (id === undefined) {
        return;
      }

      const confirmResult = await appConfirm({
        title: $tr("editor.warning.save"),
        buttons: ["yes", "no"],
      });

      if (confirmResult !== "yes") {
        return;
      }

      const label = onRequestLabelTemplate();
      label.title = title;
      label.tags = parseTags(tagsInput);

      await labelLibrary.replace(id, label);

      sortAndAssign(savedLabels.map((l) => (l.id === id ? { ...label, id } : l)));
      onSave?.();
    }, "Label save error");

  const onMakeDefaultClicked = () => {
    const label = onRequestLabelTemplate();
    label.title = title;
    label.tags = parseTags(tagsInput);
    label.thumbnailBase64 = undefined;
    try {
      LocalStoragePersistence.saveDefaultTemplate(label);
    } catch (e) {
      showError(e, "Label save error");
      return;
    }
    customDefaultTemplate = true;
    calcUsedSpace();
    onSave?.();
  };

  const onRemoveDefaultClicked = () => {
    LocalStoragePersistence.saveDefaultTemplate(undefined);
    customDefaultTemplate = false;
    calcUsedSpace();
  };

  const onSaveClicked = () =>
    runBusy(async () => {
      const label = onRequestLabelTemplate();
      label.title = title;
      label.tags = parseTags(tagsInput);
      const id = await labelLibrary.add(label);

      // the template carries a generated id of its own, the stored one must win
      sortAndAssign([...savedLabels, { ...label, id }]);
      onSave?.();

      query = "";
      if (loadError) {
        await reload();
      }
      await scrollToLabel(id);
    }, "Label save error");

  const loadLabel = async (label: ExportedLabelTemplate) => {
    let message = "";

    if (hasUnsavedChanges) {
      message = $tr("editor.warning.load");
    }

    if (label.csv) {
      if (message) {
        message += "\n";
      }
      message += "\n" + $tr("editor.warning.load.csv");
    }

    if (message) {
      const confirmResult = await appConfirm({
        title: message,
        buttons: ["yes", "no"],
      });

      if (confirmResult !== "yes") {
        return;
      }
    }

    onLoadRequested(label);
    modalRef.hide();
  };

  const onLoadClicked = async () => {
    if (selectedIndex === -1) {
      return;
    }

    await loadLabel(savedLabels[selectedIndex]);
  };

  const onLabelLoad = async (id: string) => {
    const label = savedLabels.find((l) => l.id === id);

    if (label) {
      await loadLabel(label);
    }
  };

  const onImportToCanvasClicked = async () => {
    try {
      const contents = await FileUtils.pickAndReadSingleTextFile("json");
      const rawData = JSON.parse(contents);
      const imported = FileUtils.parseSingleOrList(rawData, ExportedLabelTemplateSchema);

      if (imported.kind === "single") {
        await loadLabel(imported.item);
      } else if (imported.items.length > 0) {
        await loadLabel(imported.items[0]);
      }

      modalRef.hide();
    } catch (e) {
      if (e instanceof z.ZodError) {
        Toasts.zodErrors(e, "Label import error:");
      } else {
        Toasts.error(e);
      }
    }
  };

  const onImportToListClicked = async () => {
    try {
      const contents = await FileUtils.pickAndReadSingleTextFile("json");
      const rawData = JSON.parse(contents);
      const imported = FileUtils.parseSingleOrList(rawData, ExportedLabelTemplateSchema);
      const items = imported.kind === "single" ? [imported.item] : imported.items;

      if (items.length === 0) {
        return;
      }

      await runBusy(async () => {
        if (usesLabelServer) {
          // items are already validated; one request each, so reload to show what was stored
          try {
            for (const item of items) {
              await labelLibrary.add(item);
            }
          } catch (e) {
            showError(e, "Label import error:");
            await reload();
            return;
          }
        } else {
          const { zodErrors, otherErrors } = LocalStoragePersistence.appendLabels(items);

          zodErrors.forEach((e) => Toasts.zodErrors(e, "Label import error:"));
          otherErrors.forEach((e) => Toasts.error(e));

          if (zodErrors.length !== 0 || otherErrors.length !== 0) {
            return;
          }
        }

        await reload();
        selectedId = undefined;
        query = "";

        Toasts.message(
          items.length === 1
            ? $tr("params.saved_labels.import.added_one")
            : $tr("params.saved_labels.import.added_many").replace("{count}", String(items.length)),
        );
      }, "Label import error:");
    } catch (e) {
      if (e instanceof z.ZodError) {
        Toasts.zodErrors(e, "Label import error:");
      } else {
        Toasts.error(e);
      }
    }
  };

  const onExportClicked = () => {
    try {
      const label = onRequestLabelTemplate();
      if (title) {
        label.title = title.replaceAll(/[\\/:*?"<>|]/g, "_");
      }
      FileUtils.saveLabelAsJson(label);
      onSave?.();
    } catch (e) {
      Toasts.zodErrors(e, "Canvas save error:");
    }
  };

  const onExportAllClicked = () => {
    try {
      FileUtils.saveLabelsAsJson(savedLabels);
      onSave?.();
    } catch (e) {
      if (e instanceof z.ZodError) {
        Toasts.zodErrors(e, "Labels export error:");
      } else {
        Toasts.error(e);
      }
    }
  };

  const onExportPngClicked = () => {
    try {
      FileUtils.saveCanvasAsPng(canvas);
    } catch (e) {
      Toasts.zodErrors(e, "Canvas save error:");
    }
  };
  const onExportZplClicked = () => {
    try {
      const result = canvasToZpl(canvas);
      FileUtils.saveTextFile(`label_${FileUtils.timestamp()}.zpl`, result.zpl);
    } catch (e) {
      Toasts.zodErrors(e, "Canvas save error:");
    }
  };

  const onExportUrlClicked = async () => {
    try {
      const label = onRequestLabelTemplate();
      const url = await FileUtils.makeLabelUrl(label);

      if (url.length > 2000) {
        const confirmResult = await appConfirm({
          title: $tr("params.saved_labels.save.url.warn"),
          buttons: ["yes", "no"],
        });

        if (confirmResult !== "yes") {
          return;
        }
      }

      await navigator.clipboard.writeText(url);
      Toasts.message($tr("params.saved_labels.save.url.copied"));
      onSave?.();
    } catch (e) {
      Toasts.error(e);
    }
  };

  // a label hidden by the search must never stay the target of Replace
  $effect(() => {
    if (selectedId !== undefined && !visibleLabels.some((l) => l.id === selectedId)) {
      selectedId = undefined;
      title = "";
      tagsInput = "";
    }
  });

  // AppModal takes a plain string title, so the muted count is attached to its heading
  $effect(() => {
    const heading = bodyEl?.closest(".modal-content")?.querySelector<HTMLElement>(".modal-title");

    if (!heading) {
      return;
    }

    if (loading || loadError) {
      delete heading.dataset.count;
    } else {
      heading.dataset.count = String(savedLabels.length);
    }
  });

  const onShown = () => {
    if (!browserInfo.isMobile) {
      searchEl?.focus();
    }
  };

  onMount(() => {
    initialLoad();
  });
</script>

<AppModal title={$tr("params.saved_labels.title")} {onClose} onShow={onShown} bind:this={modalRef} size="xl" tall>
  <div class="library" bind:this={bodyEl}>
    <div class="toolbar">
      <div class="search">
        <MdIcon icon="search" />
        <input
          bind:this={searchEl}
          bind:value={query}
          class="form-control"
          type="text"
          enterkeyhint="search"
          placeholder={$tr("params.saved_labels.search")}
          aria-label={$tr("params.saved_labels.search")} />
        {#if query}
          <button
            type="button"
            class="clear"
            title={$tr("params.saved_labels.search.clear")}
            aria-label={$tr("params.saved_labels.search.clear")}
            onclick={() => {
              query = "";
              searchEl?.focus();
            }}>
            <MdIcon icon="close" />
          </button>
        {/if}
      </div>

      <select
        class="form-select sort"
        value={sortMode}
        onchange={onSortChanged}
        aria-label={$tr("params.saved_labels.sort")}>
        <option value="date_desc">{$tr("params.saved_labels.sort.date_desc")}</option>
        <option value="date_asc">{$tr("params.saved_labels.sort.date_asc")}</option>
        <option value="title_asc">{$tr("params.saved_labels.sort.title_asc")}</option>
        <option value="title_desc">{$tr("params.saved_labels.sort.title_desc")}</option>
      </select>

      <div class="dropdown">
        <button
          type="button"
          class="btn btn-secondary dropdown-toggle"
          data-bs-toggle="dropdown"
          aria-expanded="false"
          title={$tr("params.saved_labels.load.json")}>
          <MdIcon icon="file_upload" />
          <span class="menu-text">{$tr("params.saved_labels.load.json")}</span>
        </button>
        <ul class="dropdown-menu dropdown-menu-end">
          <li>
            <button type="button" class="dropdown-item" onclick={onImportToCanvasClicked}>
              {$tr("params.saved_labels.load.json.canvas")}
            </button>
          </li>
          <li>
            <button type="button" class="dropdown-item" onclick={onImportToListClicked} disabled={busy}>
              {$tr("params.saved_labels.load.json.list")}
            </button>
          </li>
        </ul>
      </div>

      <div class="dropdown">
        <button
          type="button"
          class="btn btn-secondary dropdown-toggle"
          data-bs-toggle="dropdown"
          aria-expanded="false"
          title={$tr("params.saved_labels.save.json")}>
          <MdIcon icon="file_download" />
          <span class="menu-text">{$tr("params.saved_labels.save.json")}</span>
        </button>
        <ul class="dropdown-menu dropdown-menu-end">
          <li><h6 class="dropdown-header">{$tr("params.saved_labels.export.current")}</h6></li>
          <li>
            <button type="button" class="dropdown-item" onclick={onExportClicked}>
              {$tr("params.saved_labels.export.json")}
            </button>
          </li>
          <li>
            <button type="button" class="dropdown-item" onclick={onExportPngClicked}>
              {$tr("params.saved_labels.export.png")}
            </button>
          </li>
          <li>
            <button type="button" class="dropdown-item" onclick={onExportZplClicked}>
              {$tr("params.saved_labels.export.zpl")}
            </button>
          </li>
          {#if !isStandalone}
            <li>
              <button type="button" class="dropdown-item" onclick={onExportUrlClicked}>
                {$tr("params.saved_labels.save.url")}
              </button>
            </li>
          {/if}
          <li><hr class="dropdown-divider" /></li>
          <li><h6 class="dropdown-header">{$tr("params.saved_labels.export.all")}</h6></li>
          <li>
            <button type="button" class="dropdown-item" onclick={onExportAllClicked} disabled={!savedLabels.length}>
              {$tr("params.saved_labels.export.json")}
            </button>
          </li>
        </ul>
      </div>
    </div>

    <div class="hint">
      <MdIcon icon={usesLabelServer ? "dns" : "computer"} />
      {#if usesLabelServer}
        {$tr("params.saved_labels.storage.server")}
      {:else}
        {$tr("params.saved_labels.storage.browser")} · {usedSpace} {$tr("params.saved_labels.kb_used")}
      {/if}
    </div>

    {#if csvEnabled}
      <div class="small text-warning">{$tr("params.saved_labels.save.withcsv")}</div>
    {/if}

    {#if loading}
      <div class="state" role="status">{$tr("params.saved_labels.loading")}</div>
    {:else if loadError}
      <div class="state" role="alert">
        <strong>{$tr("params.saved_labels.load_error")}</strong>
        <span>{loadError}</span>
        <button type="button" class="btn btn-secondary" onclick={initialLoad} disabled={busy}>
          <MdIcon icon="refresh" />
          {$tr("params.saved_labels.retry")}
        </button>
      </div>
    {:else if savedLabels.length === 0}
      <div class="state">
        <strong>{$tr("params.saved_labels.empty")}</strong>
        <span>{$tr("params.saved_labels.empty.hint")}</span>
        <button type="button" class="btn btn-secondary" onclick={onImportToListClicked} disabled={busy}>
          <MdIcon icon="file_upload" />
          {$tr("params.saved_labels.empty.import")}
        </button>
      </div>
    {:else if visibleLabels.length === 0}
      <div class="state" role="status">
        <span>{$tr("params.saved_labels.no_hits").replace("{query}", () => query.trim())}</span>
        <button type="button" class="btn btn-secondary" onclick={() => (query = "")}>
          {$tr("params.saved_labels.search.clear")}
        </button>
      </div>
    {:else}
      <SavedLabelsBrowser
        labels={visibleLabels}
        {selectedId}
        {lang}
        onSelect={onLabelSelected}
        onLoad={onLabelLoad}
        onDelete={onLabelDelete}
        onExport={onLabelExport} />
    {/if}
  </div>

  {#snippet footer()}
    <div class="foot">
      <div class="row-selected">
        {#if selectedLabel}
          <span class="name">
            <span class="caption">{$tr("params.saved_labels.selected")}</span>
            {selectedLabel.title || $tr("params.saved_labels.untitled")}
          </span>
          <button
            type="button"
            class="btn btn-secondary"
            title={$tr("params.saved_labels.save.browser.replace.hint")}
            onclick={onSaveReplaceClicked}
            disabled={busy}>
            <MdIcon icon="edit_note" />
            {$tr("params.saved_labels.save.browser.replace")}
          </button>
          <button type="button" class="btn btn-primary" onclick={onLoadClicked}>
            <MdIcon icon="folder_open" />
            {$tr("params.saved_labels.load.browser")}
          </button>
        {:else if savedLabels.length}
          <span class="name caption">{$tr("params.saved_labels.selected.none")}</span>
        {/if}
      </div>

      <form
        class="row-current"
        onsubmit={(e) => {
          e.preventDefault();
          onSaveClicked();
        }}>
        <label class="caption" for="saved-label-title">{$tr("params.saved_labels.export.current")}</label>
        <input
          id="saved-label-title"
          class="form-control"
          type="text"
          placeholder={$tr("params.saved_labels.label_title.placeholder")}
          bind:value={title} />
        <input
          id="saved-label-tags"
          class="form-control"
          type="text"
          placeholder={$tr("params.saved_labels.tags.placeholder")}
          aria-label={$tr("params.saved_labels.tags")}
          bind:value={tagsInput} />
        <span class="default">
          <button type="button" class="btn quiet" onclick={onMakeDefaultClicked}>
            {$tr("params.saved_labels.make_default")}
          </button>
          {#if customDefaultTemplate}
            <button
              type="button"
              class="btn quiet"
              title={$tr("params.saved_labels.remove_default")}
              aria-label={$tr("params.saved_labels.remove_default")}
              onclick={onRemoveDefaultClicked}>
              <MdIcon icon="close" />
            </button>
          {/if}
        </span>
        <button type="submit" class="btn save {selectedLabel ? 'btn-secondary' : 'btn-primary'}" disabled={busy}>
          <MdIcon icon="save" />
          {$tr("params.saved_labels.save.browser")}
        </button>
      </form>
    </div>
  {/snippet}
</AppModal>

<style>
  :global(.modal-title[data-count]::after) {
    content: attr(data-count);
    margin-left: 8px;
    font-weight: 400;
    color: var(--nb-text-3, #85858b);
    font-variant-numeric: tabular-nums;
  }

  .library,
  .foot {
    --control: 32px;
    font-size: 0.875rem;
  }

  .library {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .library :global(.btn),
  .foot .btn,
  .form-control,
  .form-select {
    min-height: var(--control);
    padding-block: 0;
    font-size: 0.875rem;
    border-radius: var(--nb-radius-control, 8px);
  }

  .library :global(.mdi),
  .foot :global(.mdi) {
    font-size: 18px;
    vertical-align: -4px;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .search {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1 1 224px;
  }

  .search > :global(.mdi) {
    position: absolute;
    left: 8px;
    color: var(--nb-text-3, #85858b);
    pointer-events: none;
  }

  .search input {
    padding-left: 32px;
    padding-right: var(--control);
  }

  .clear {
    position: absolute;
    right: 0;
    width: var(--control);
    height: var(--control);
    padding: 0;
    border: 0;
    background: none;
    color: var(--nb-text-2, #a1a1a6);
    border-radius: var(--nb-radius-control, 8px);
  }

  .sort {
    width: auto;
    flex: 0 1 auto;
  }

  .hint {
    padding: 0 4px;
    font-size: 0.75rem;
    color: var(--nb-text-3, #85858b);
    font-variant-numeric: tabular-nums;
  }

  .state {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
    color: var(--nb-text-2, #a1a1a6);
    overflow-wrap: anywhere;
  }

  .state strong {
    color: var(--nb-text, #ededed);
    font-weight: 500;
  }

  .state span {
    max-width: 48ch;
  }

  .foot {
    width: 100%;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .row-selected,
  .row-current {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .row-selected {
    justify-content: flex-end;
    min-height: var(--control);
  }

  .row-current {
    margin: 0;
    padding-top: 12px;
    border-top: 1px solid var(--nb-line, rgba(237, 237, 237, 0.08));
  }

  .name {
    flex: 1 1 160px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .caption {
    margin-right: 8px;
    color: var(--nb-text-2, #a1a1a6);
  }

  .name.caption {
    white-space: normal;
  }

  .row-current input {
    width: auto;
    flex: 1 1 192px;
  }

  .default {
    display: inline-flex;
  }

  .quiet {
    color: var(--nb-text-2, #a1a1a6);
  }

  .quiet:hover {
    color: var(--nb-text, #ededed);
  }

  .save {
    margin-left: auto;
  }

  @media (max-width: 576px) {
    .menu-text {
      display: none;
    }

    .sort {
      flex: 1 1 0;
    }

    .row-selected .name {
      flex-basis: 100%;
    }

    .row-current .caption {
      flex: 1 0 100%;
    }

    .row-current input {
      flex-basis: 100%;
    }
  }

  @media (pointer: coarse), (max-width: 576px) {
    .library,
    .foot {
      --control: 40px;
    }
  }
</style>
