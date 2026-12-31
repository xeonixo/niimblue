<script lang="ts">
  import { tr } from "$/utils/i18n";
  import { onMount } from "svelte";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import SavedLabelsBrowser from "$/components/designer-controls/SavedLabelsBrowser.svelte";
  import { ExportedLabelTemplateSchema, type ExportedLabelTemplate } from "$/types";
  import { LocalStoragePersistence } from "$/utils/persistence";
  import { Toasts } from "$/utils/toasts";
  import * as labelLibrary from "$/utils/label_library";
  import { usesLabelServer } from "$/utils/label_library";
  import { FileUtils } from "$/utils/file_utils";
  import * as fabric from "fabric";
  import { isStandaloneApp } from "$/utils/browser.svelte";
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
  let usedSpace = $state<number>(0);
  let customDefaultTemplate = $state<boolean>(LocalStoragePersistence.hasCustomDefaultTemplate());
  let isStandalone = isStandaloneApp();
  let modalRef: AppModal;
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

  const toggleSortType = () => {
    let newMode = sortMode;

    if (sortMode.startsWith("date")) {
      newMode = sortMode === "date_desc" ? "title_desc" : "title_asc";
    } else {
      newMode = sortMode === "title_desc" ? "date_desc" : "date_asc";
    }

    $appConfig.savedLabelsSortMode = newMode;

    sortAndAssign(savedLabels);
    selectedId = undefined;
    title = "";
  };

  const toggleSortDirection = () => {
    let newMode = sortMode;

    if (sortMode === "date_desc") {
      newMode = "date_asc";
    } else if (sortMode === "date_asc") {
      newMode = "date_desc";
    } else if (sortMode === "title_asc") {
      newMode = "title_desc";
    } else if (sortMode === "title_desc") {
      newMode = "title_asc";
    }

    $appConfig.savedLabelsSortMode = newMode;

    sortAndAssign(savedLabels);
    selectedId = undefined;
    title = "";
  };

  const calcUsedSpace = () => {
    usedSpace = LocalStoragePersistence.usedSpace();
  };

  const onLabelSelected = (index: number) => {
    selectedId = savedLabels[index]?.id;
    title = savedLabels[index]?.title ?? "";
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
  };

  const onLabelExport = (idx: number) => {
    try {
      FileUtils.saveLabelAsJson(savedLabels[idx]);
    } catch (e) {
      Toasts.zodErrors(e, "Canvas save error:");
    }
  };

  const onLabelDelete = async (idx: number) => {
    const id = savedLabels[idx].id!;

    try {
      await labelLibrary.remove(id);
    } catch (e) {
      showError(e, "Label delete error:");
      return;
    }

    sortAndAssign(savedLabels.filter((l) => l.id !== id));
    selectedId = undefined;
    title = "";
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

      await labelLibrary.replace(id, label);

      sortAndAssign(savedLabels.map((l) => (l.id === id ? { ...label, id } : l)));
      onSave?.();
    }, "Label save error");

  const onMakeDefaultClicked = () => {
    const label = onRequestLabelTemplate();
    label.title = title;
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
      const id = await labelLibrary.add(label);

      // the template carries a generated id of its own, the stored one must win
      sortAndAssign([...savedLabels, { ...label, id }]);
      onSave?.();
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
  }

  const onLoadClicked = async () => {
    if (selectedIndex === -1) {
      return;
    }

    await loadLabel(savedLabels[selectedIndex]);
  };

  const onImportToCanvasClicked = async () => {
    try {
      const contents = await FileUtils.pickAndReadSingleTextFile("json");
      const rawData = JSON.parse(contents);
      const imported = FileUtils.parseSingleOrList(rawData, ExportedLabelTemplateSchema);

      if(imported.kind === "single") {
        await loadLabel(imported.item);
      } else if(imported.items.length > 0) {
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

  onMount(() => {
    runBusy(reload, "Labels load error:");
  });
</script>

<AppModal
  title={$tr(usesLabelServer ? "params.saved_labels.menu_title.server" : "params.saved_labels.menu_title")} {onClose} bind:this={modalRef} size="lg">
  <div class="mb-1">
    {#if !usesLabelServer}
      {usedSpace}
      {$tr("params.saved_labels.kb_used")}
    {/if}

    {#if csvEnabled}
      <div class="pt-1 text-warning">
        {$tr("params.saved_labels.save.withcsv")}
      </div>
    {/if}
  </div>

  <div class="mb-1 d-flex align-items-center gap-1">
    <div class="btn-group btn-group-sm">
      <button
        type="button"
        class="btn btn-outline-secondary dropdown-toggle"
        data-bs-toggle="dropdown"
        aria-expanded="false">
        <MdIcon icon="data_object" />
        {$tr("params.saved_labels.load.json")}
      </button>
      <ul class="dropdown-menu">
        <li>
          <button class="dropdown-item" onclick={onImportToCanvasClicked}>
            {$tr("params.saved_labels.load.json.canvas")}
          </button>
        </li>
        <li>
          <button class="dropdown-item" onclick={onImportToListClicked} disabled={busy}>
            {$tr("params.saved_labels.load.json.list")}
          </button>
        </li>
      </ul>
    </div>

    <div class="btn-group btn-group-sm">
      <button
        type="button"
        class="btn btn-outline-secondary dropdown-toggle"
        data-bs-toggle="dropdown"
        aria-expanded="false">
        <MdIcon icon="data_object" />
        {$tr("params.saved_labels.save.json")}
      </button>
      <ul class="dropdown-menu">
        <li><h6 class="dropdown-header">{$tr("params.saved_labels.export.current")}</h6></li>
        <li>
          <button class="dropdown-item" onclick={onExportClicked}>
            {$tr("params.saved_labels.export.json")}
          </button>
        </li>
        <li>
          <button class="dropdown-item" onclick={onExportPngClicked}>
            {$tr("params.saved_labels.export.png")}
          </button>
        </li>
        <li>
          <button class="dropdown-item" onclick={onExportZplClicked}>
            {$tr("params.saved_labels.export.zpl")}
          </button>
        </li>
        {#if !isStandalone}
          <li>
            <button class="dropdown-item" onclick={onExportUrlClicked}>
              {$tr("params.saved_labels.save.url")}
            </button>
          </li>
        {/if}
        <li><hr class="dropdown-divider" /></li>
        <li><h6 class="dropdown-header">{$tr("params.saved_labels.export.all")}</h6></li>
        <li>
          <button class="dropdown-item" onclick={onExportAllClicked}>
            {$tr("params.saved_labels.export.json")}
          </button>
        </li>
      </ul>
    </div>

    <div class="btn-group btn-group-sm ms-auto">
      <button class="btn btn-outline-secondary" onclick={toggleSortType}>
        <MdIcon icon={sortMode.startsWith("date") ? "schedule" : "sort_by_alpha"} />
      </button>
      <button class="btn btn-outline-secondary" onclick={toggleSortDirection}>
        <MdIcon icon={["date_desc", "title_desc"].includes(sortMode) ? "arrow_downward" : "arrow_upward"} />
      </button>
    </div>
  </div>

  <SavedLabelsBrowser
    class="mb-1"
    {selectedIndex}
    labels={savedLabels}
    onItemClicked={onLabelSelected}
    onItemDelete={onLabelDelete}
    onItemExport={onLabelExport} />

  <div class="input-group flex-nowrap input-group-sm">
    <span class="input-group-text">{$tr("params.saved_labels.label_title")}</span>
    <input
      class="form-control"
      type="text"
      placeholder={$tr("params.saved_labels.label_title.placeholder")}
      bind:value={title} />
  </div>

  {#snippet footer()}
    <div class="btn-group btn-group-sm make-default">
      <button class="btn text-secondary" onclick={onMakeDefaultClicked}>
        {$tr("params.saved_labels.make_default")}
      </button>
      {#if customDefaultTemplate}
        <button class="btn text-secondary" onclick={onRemoveDefaultClicked}>
          <MdIcon icon="close" />
        </button>
      {/if}
    </div>

    <button class="btn btn-sm btn-secondary" onclick={onSaveClicked} disabled={busy}>
      <MdIcon icon="save" />
      {$tr("params.saved_labels.save.browser")}
    </button>

    {#if selectedIndex !== -1}
      <button class="btn btn-sm btn-secondary" onclick={onSaveReplaceClicked} disabled={busy}>
        <MdIcon icon="edit_note" />
        {$tr("params.saved_labels.save.browser.replace")}
      </button>

      <button class="btn btn-sm btn-primary" onclick={onLoadClicked}>
        <MdIcon icon="folder" />
        {$tr("params.saved_labels.load.browser")}
      </button>
    {/if}
  {/snippet}
</AppModal>

<style>
  .make-default {
    margin-right: auto;
  }
</style>
