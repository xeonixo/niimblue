<script lang="ts">
  import Dropdown from "bootstrap/js/dist/dropdown";
  import * as fabric from "fabric";
  import { onDestroy, onMount, tick } from "svelte";
  import { ArUcoMarker } from "$/fabric-object/aruco";
  import { Barcode } from "$/fabric-object/barcode";
  import { DataMatrix } from "$/fabric-object/datamatrix";
  import { QRCode } from "$/fabric-object/qrcode";
  import { iconCodepoints, type MaterialIcon } from "$/styles/mdi_icons";
  import {
    appConfig,
    automation,
    connectionState,
    cloudTemplateLoadRequest,
    csvData,
    labelPropsUpdateRequest,
    loadedFonts,
    printerInfo,
  } from "$/stores/app";
  import {
    type LabelUnit,
    type ExportedLabelTemplate,
    type FabricJson,
    type LabelProps,
    type MoveDirection,
    type OjectType,
  } from "$/types";
  import { FileUtils } from "$/utils/file_utils";
  import { tr } from "$/utils/i18n";
  import { LabelDesignerObjectHelper } from "$/utils/label_designer_object_helper";
  import { LocalStoragePersistence } from "$/utils/persistence";
  import { Toasts } from "$/utils/toasts";
  import { UndoRedo, type UndoState } from "$/utils/undo_redo";
  import BarcodeParamsPanel from "$/components/designer-controls/BarcodeParamsControls.svelte";
  import CsvControl from "$/components/dialogs/CsvControl.svelte";
  import GenericObjectParamsControls from "$/components/designer-controls/GenericObjectParamsControls.svelte";
  import IconPicker from "$/components/dialogs/IconPicker.svelte";
  import LabelPropsEditor from "$/components/dialogs/LabelPropsEditor.svelte";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import ObjectPicker from "$/components/dialogs/ObjectPicker.svelte";
  import PrintPreview from "$/components/dialogs/PrintPreview.svelte";
  import ArUcoParamsPanel from "$/components/designer-controls/ArUcoParamsControls.svelte";
  import DataMatrixParamsPanel from "$/components/designer-controls/DataMatrixParamsControls.svelte";
  import QrCodeParamsPanel from "$/components/designer-controls/QRCodeParamsControls.svelte";
  import TextParamsControls from "$/components/designer-controls/TextParamsControls.svelte";
  import DateTimeParamsControls from "$/components/designer-controls/DateTimeParamsControls.svelte";
  import { TextboxExt } from "$/fabric-object/textbox-ext";
  import { refreshLiveDateTimes } from "$/utils/datetime";
  import VariableInsertControl from "$/components/designer-controls/VariableInsertControl.svelte";
  import { DEFAULT_LABEL_PROPS } from "$/defaults";
  import { LabelDesignerUtils } from "$/utils/label_designer_utils";
  import { LabelPropsUtils } from "$/utils/label_props_utils";
  import SavedLabelsMenu from "$/components/dialogs/SavedLabelsMenu.svelte";
  import { CustomCanvas } from "$/fabric-object/custom_canvas";
  import VectorParamsControls from "$/components/designer-controls/VectorParamsControls.svelte";
  import { CanvasUtils } from "$/utils/canvas_utils";
  import { appConfirm } from "$/stores/confirm";
  import { PdfImage, type PdfPreviewSource } from "$/fabric-object/pdf";
  import PdfControls from "$/components/designer-controls/PdfControls.svelte";

  type DialogName = "none" | "preview" | "label_props" | "saved_labels" | "csv_props" | "icon_picker" | "object_picker";

  let htmlCanvas: HTMLCanvasElement;
  let stage: HTMLDivElement;
  let fittedZoom = 1;
  let stageObserver: ResizeObserver | undefined;
  let currentDialog = $state<DialogName>("none");

  let fabricCanvas = $state<CustomCanvas>();
  let labelProps = $state<LabelProps>(DEFAULT_LABEL_PROPS);
  let selectedObject = $state<fabric.FabricObject | undefined>(undefined);
  let selectedCount = $state<number>(0);
  let editRevision = $state<number>(0);
  let printNow = $state<boolean>(false);
  let csvEnabled = $state<boolean>(false);
  let windowWidth = $state<number>(0);
  let undoState = $state<UndoState>({ undoDisabled: false, redoDisabled: false });
  let liveDateTimeTimer: ReturnType<typeof setInterval> | undefined;
  let zoomText = $state<string>("100%");
  let hasUnsavedChanges = $state<boolean>(false);

  const undo = new UndoRedo();
  const pxSize = $derived(LabelPropsUtils.sizeToPx(labelProps));

  const discardSelection = () => {
    fabricCanvas!.discardActiveObject();
    fabricCanvas!.requestRenderAll();
    selectedObject = undefined;
    selectedCount = 0;
    editRevision = 0;
  };

  const loadLabelData = async (data: ExportedLabelTemplate) => {
    undo.paused = true;
    onUpdateLabelProps(data.label);
    if (data.csv) {
      $csvData = data.csv;
      csvEnabled = true;
    }
    await FileUtils.loadCanvasState(fabricCanvas!, data.canvas);
    undo.paused = false;
  };

  undo.onLabelUpdate = async (data) => {
    await loadLabelData(data);
    hasUnsavedChanges = true;
  };

  undo.onStateUpdate = (state: UndoState) => {
    undoState = state;
  };

  const deleteSelected = () => {
    LabelDesignerUtils.deleteSelection(fabricCanvas!);
    discardSelection();
  };

  const cloneSelected = () => {
    LabelDesignerUtils.cloneSelection(fabricCanvas!).then(() => undo.push(fabricCanvas!, labelProps));
  };

  const moveSelected = (direction: MoveDirection, ctrl?: boolean) => {
    LabelDesignerUtils.moveSelection(fabricCanvas!, direction, ctrl);
    undo.push(fabricCanvas!, labelProps);
    // refresh the position inputs
    editRevision++;
  };

  /** CSS-only zoom: print output, templates and thumbnails keep the label's own pixels */
  const fitZoom = () => {
    const { width, height } = fabricCanvas!;
    // the narrow layout's stage grows with its content, so only its minimum height is usable
    const stageHeight = window.matchMedia("(min-width: 992px)").matches ? stage.clientHeight : 320;
    const roomy = Math.min((0.6 * stage.clientWidth) / width, (0.6 * stageHeight) / height);
    // 96: stage padding and the size caption
    const fitting = Math.min(1, (stage.clientWidth - 34) / width, (stageHeight - 96) / height);
    // whole factors draw every printer dot the same size: take one if it is close to 60 %
    const whole = Math.abs(Math.round(roomy) - roomy) <= 0.15 * roomy ? Math.round(roomy) : roomy;
    fabricCanvas!.virtualZoom(roomy >= 1 ? Math.min(whole, 3) : fitting);
    fittedZoom = fabricCanvas!.getVirtualZoom();
  };

  const toggleZoom = () => {
    if (fabricCanvas!.getVirtualZoom() === fittedZoom && fittedZoom !== 1) {
      fabricCanvas!.resetVirtualZoom();
    } else {
      fitZoom();
    }
  };

  /** Canvas shortcuts must not reach the label hidden behind a dialog */
  const isDialogOpen = (e: Event) =>
    // the target check covers a dialog that already closed itself on this very Escape
    document.body.classList.contains("modal-open") ||
    !!document.querySelector(".modal.show") ||
    (e.target instanceof Element && !!e.target.closest(".modal"));

  const onKeyDown = (e: KeyboardEvent) => {
    if (isDialogOpen(e)) {
      return;
    }

    const key: string = e.key.toLowerCase();
    // windows and linux users are used to ctrl, mac users use cmd
    const cmdOrCtrl = e.metaKey || e.ctrlKey;

    // Esc
    if (key === "escape") {
      discardSelection();
      return;
    }

    if (LabelDesignerUtils.isAnyInputFocused(fabricCanvas!)) {
      return;
    }

    // Arrows
    if (key.startsWith("arrow")) {
      moveSelected(key.slice("arrow".length) as MoveDirection, cmdOrCtrl);
      return;
    }

    if (e.repeat) {
      return;
    }

    // Ctrl + D
    if (cmdOrCtrl && key === "d") {
      e.preventDefault();
      cloneSelected();
      return;
    }

    // Ctrl + Y, Ctrl + Shift + Z
    if ((cmdOrCtrl && key === "y") || (cmdOrCtrl && e.shiftKey && key === "z")) {
      e.preventDefault();
      if (!undoState.redoDisabled) {
        undo.redo();
      }
      return;
    }

    // Ctrl + Z
    if (cmdOrCtrl && key === "z") {
      e.preventDefault();
      if (!undoState.undoDisabled) {
        undo.undo();
      }
      return;
    }

    // Del
    if (key === "delete" || key === "backspace") {
      deleteSelected();
      return;
    }
  };

  const onUpdateLabelProps = (newProps: LabelProps) => {
    labelProps = newProps;
    hasUnsavedChanges = true;
    const size = LabelPropsUtils.sizeToPx(labelProps);
    const resized = size.width !== fabricCanvas!.width || size.height !== fabricCanvas!.height;
    fabricCanvas!.setDimensions(size);
    if (resized) {
      fitZoom();
    } else {
      fabricCanvas!.virtualZoom(fabricCanvas!.getVirtualZoom());
    }
    try {
      LocalStoragePersistence.saveLastLabelProps(labelProps);
      undo.push(fabricCanvas!, labelProps);
    } catch (e) {
      Toasts.zodErrors(e, "Label parameters save error:");
    }
  };

  const updateDimensions = (width: number, height: number, unit: LabelUnit, dpmm: number) => {
    applyLabelPreset({ printDirection: "top", unit, width, height, dpmm });
  };

  const applyLabelPreset = (preset: Partial<LabelProps>) => {
    onUpdateLabelProps({ ...labelProps, ...preset });
  };

  const exportCurrentLabel = (): ExportedLabelTemplate => {
    return FileUtils.makeExportedLabel(fabricCanvas!, labelProps, csvEnabled);
  };

  const onLoadRequested = (label: ExportedLabelTemplate) => {
    loadLabelData(label).then(() => {
      fitZoom();
      undo.push(fabricCanvas!, labelProps);
      hasUnsavedChanges = false;
    });
  };

  const onSave = () => {
    hasUnsavedChanges = false;
  };

  const pdfImageReady = async (img: PdfImage) => {
    fabricCanvas!.add(img);
    fabricCanvas!.setActiveObject(img);
    undo.push(fabricCanvas!, labelProps);
    editRevision++;
  };

  const onPdfPageChanged = () => {
    fabricCanvas?.requestRenderAll();
    hasUnsavedChanges = true;
    editRevision++;
  };

  const getPdfSourcesForPreview = (): PdfPreviewSource[] => {
    const canvas = fabricCanvas;
    if (!canvas) {
      return [];
    }

    return canvas.getObjects().flatMap((obj, objectIndex) =>
      obj instanceof PdfImage && obj.hasPdfDocument() ? [{ objectIndex, pdf: obj }] : [],
    );
  };

  const onObjectPicked = (objectType: OjectType) => {
    const obj = LabelDesignerObjectHelper.addObject(fabricCanvas!, objectType);
    if (obj !== undefined) {
      fabricCanvas!.setActiveObject(obj);
      undo.push(fabricCanvas!, labelProps);
    }
  };

  const onIconPicked = (i: MaterialIcon) => {
    // todo: icon is not vertically centered
    LabelDesignerObjectHelper.addStaticText(fabricCanvas!, String.fromCodePoint(iconCodepoints[i]), {
      fontFamily: "Material Icons",
      fontSize: 100,
    });
    undo.push(fabricCanvas!, labelProps);
  };

  const onSvgIconPicked = (i: string) => {
    LabelDesignerObjectHelper.addSvg(fabricCanvas!, i);
    undo.push(fabricCanvas!, labelProps);
  };

  const openPreview = () => {
    printNow = false;
    currentDialog = "preview";
  };

  const openPreviewAndPrint = () => {
    printNow = true;
    currentDialog = "preview";
  };

  const controlValueUpdated = () => {
    if (selectedObject) {
      selectedObject.setCoords();
      selectedObject.dirty = true;
      undo.push(fabricCanvas!, labelProps);
    }
    fabricCanvas!.requestRenderAll();

    // trigger reactivity for controls
    editRevision++;
  };

  const getCanvasForPreview = (): FabricJson => {
    return fabricCanvas!.toJSON();
  };

  const onCsvPlaceholderPicked = (name: string) => {
    const obj = LabelDesignerObjectHelper.addText(fabricCanvas!, `{${name}}`, {
      textAlign: "left",
      originX: "left",
      originY: "top",
    });
    fabricCanvas!.setActiveObject(obj);
    undo.push(fabricCanvas!, labelProps);
  };

  const onPaste = async (event: ClipboardEvent) => {
    if (isDialogOpen(event) || LabelDesignerUtils.isAnyInputFocused(fabricCanvas!)) {
      return;
    }

    const openedDropdowns = document.querySelectorAll(".dropdown-menu.show");
    if (openedDropdowns.length > 0) {
      return;
    }

    if (event.clipboardData != null) {
      event.preventDefault();
      const obj = await LabelDesignerObjectHelper.addObjectFromClipboard(fabricCanvas!, event.clipboardData);

      if (obj !== undefined) {
        fabricCanvas!.setActiveObject(obj);
        undo.push(fabricCanvas!, labelProps);
      }
    }
  };

  const newLabel = async () => {
    if (hasUnsavedChanges) {
      const result = await appConfirm({
        title: $tr("editor.new.confirm"),
        buttons: ["yes", "no"],
      });
      if (result !== "yes") {
        return;
      }
    }
    undo.push(fabricCanvas!, labelProps);
    discardSelection();
    fabricCanvas!.clear();
    hasUnsavedChanges = false;
  };

  const clearCanvas = async () => {
    const result = await appConfirm({
      title: $tr("editor.clear.confirm"),
      buttons: ["yes", "no"],
    });

    if (result === "yes") {
      undo.push(fabricCanvas!, labelProps);
      fabricCanvas!.clear();
    }
  };

  const toggleGrid = () => {
    const newVal = !$appConfig.gridEnabled;
    appConfig.update((cfg) => ({ ...cfg, gridEnabled: newVal }));
    fabricCanvas?.setGridEnabled(newVal);
  };

  const loadLabelFromUrl = async () => {
    try {
      const urlTemplate = await FileUtils.readLabelFromUrl();

      if (urlTemplate === null) {
        return false;
      }

      const confirmResult = await appConfirm({
        title: $tr("params.saved_labels.load.url.warn"),
        buttons: ["yes", "no"],
      });

      if (confirmResult === "yes") {
        onLoadRequested(urlTemplate);
        Toasts.message($tr("params.saved_labels.load.url.loaded"));
        return true;
      }
    } catch (e) {
      Toasts.error(e);
    }
    return false;
  };

  const loadDefaultLabel = async () => {
    const urlLoaded = await loadLabelFromUrl();

    if (urlLoaded) {
      return;
    }

    try {
      const defaultTemplate = LocalStoragePersistence.loadDefaultTemplate();

      if (defaultTemplate !== null) {
        onLoadRequested(defaultTemplate);
        return;
      }
    } catch (e) {
      Toasts.error(e);
    }

    LabelDesignerObjectHelper.addText(fabricCanvas!, $tr("editor.default_text"));
  };

  const renderOnFontsChanged = () => {
    fabricCanvas?.forEachObject((o) => {
      if (o instanceof fabric.Textbox) {
        o.dirty = true;
      }
    });
    fabricCanvas?.requestRenderAll();
  };

  onMount(async () => {
    try {
      const savedLabelProps = LocalStoragePersistence.loadLastLabelProps();
      if (savedLabelProps !== null) {
        labelProps = savedLabelProps;
      }
    } catch (e) {
      Toasts.zodErrors(e, "Label parameters load error:");
    }

    fabricCanvas = new CustomCanvas(htmlCanvas, {
      width: pxSize.width,
      height: pxSize.height,
    });
    fabricCanvas.setLabelProps(labelProps);
    fabricCanvas.onZoomChange = (z) => {
      zoomText = Math.round(z * 100) + "%";
    };
    fabricCanvas.setGridEnabled(!!$appConfig.gridEnabled);

    await loadDefaultLabel();

    fitZoom();
    // follow the window, but leave a zoom chosen by hand alone
    stageObserver = new ResizeObserver(() => {
      if (fabricCanvas!.getVirtualZoom() === fittedZoom) {
        fitZoom();
      }
    });
    stageObserver.observe(stage);

    window.addEventListener("hashchange", loadLabelFromUrl);
    window.addEventListener("beforeunload", warnBeforeUnload);

    undo.push(fabricCanvas, labelProps);
    hasUnsavedChanges = false;
    liveDateTimeTimer = setInterval(() => {
      if (fabricCanvas && refreshLiveDateTimes(fabricCanvas)) {
        fabricCanvas.requestRenderAll();
      }
    }, 1000);

    // force close dropdowns on touch devices
    fabricCanvas.on("mouse:down", (): void => {
      const dropdowns = document.querySelectorAll("[data-bs-toggle='dropdown']");
      dropdowns.forEach((el) => new Dropdown(el).hide());
    });

    fabricCanvas.on("object:moving", (e): void => {
      if (e.target && e.target.left !== undefined && e.target.top !== undefined) {
        // Snap to the grid only when the grid is shown; otherwise move in whole pixels.
        const step = $appConfig.gridEnabled ? (fabricCanvas?.getGridStep() ?? 1) : 1;
        e.target.set({
          left: Math.round(e.target.left / step) * step,
          top: Math.round(e.target.top / step) * step,
        });
      }
    });

    fabricCanvas.on("object:modified", (): void => {
      hasUnsavedChanges = true;
      undo.push(fabricCanvas!, labelProps);
    });

    fabricCanvas.on("object:added", (): void => {
      hasUnsavedChanges = true;
    });

    fabricCanvas.on("text:changed", () => {
      hasUnsavedChanges = true;
      editRevision++;
    });

    fabricCanvas.on("object:removed", (): void => {
      hasUnsavedChanges = true;
      undo.push(fabricCanvas!, labelProps);
    });

    fabricCanvas.on("selection:created", (e): void => {
      selectedCount = e.selected?.length ?? 0;
      selectedObject = e.selected?.length === 1 ? e.selected[0] : undefined;
      editRevision++;
    });

    fabricCanvas.on("selection:updated", (e): void => {
      selectedCount = e.selected?.length ?? 0;
      selectedObject = e.selected?.length === 1 ? e.selected[0] : undefined;
      editRevision++;
    });

    fabricCanvas.on("selection:cleared", (): void => {
      selectedObject = undefined;
      selectedCount = 0;
      editRevision++;
    });

    fabricCanvas.on("dragover", (e): void => {
      e.e.preventDefault();
    });

    fabricCanvas.on("drop:after", async (e): Promise<void> => {
      const dragEvt = e.e as DragEvent;
      dragEvt.preventDefault();

      let dropped = false;

      if (dragEvt.dataTransfer?.files) {
        for (const file of dragEvt.dataTransfer.files) {
          try {
            await LabelDesignerObjectHelper.addImageFile(fabricCanvas!, file);
            dropped = true;
          } catch (e) {
            Toasts.error(e);
          }
        }

        if (dropped) {
          undo.push(fabricCanvas!, labelProps);
        }
      }
    });

    fabricCanvas.on("object:scaling", (e): void => {
      if (!e.target) {
        return;
      }

      CanvasUtils.fixFabricObjectScale(e.target);
    });

    if ($automation !== undefined) {
      if ($automation.startPrint !== undefined) {
        if ($automation.startPrint === "immediately") {
          openPreview();
        } else if ($automation.startPrint === "after_connect") {
          const unsubscribe = connectionState.subscribe((st) => {
            if (st === "connected") {
              tick().then(() => unsubscribe());
              openPreviewAndPrint();
            }
          });
        }
      }
    }
  });

  const warnBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsavedChanges) return;
    event.preventDefault();
    event.returnValue = "";
  };

  onMount(() =>
    labelPropsUpdateRequest.subscribe((preset) => {
      if (preset) {
        applyLabelPreset(preset);
      }
    }),
  );

  onMount(() =>
    cloudTemplateLoadRequest.subscribe((template) => {
      if (template) {
        onLoadRequested(template);
      }
    }),
  );

  onDestroy(() => {
    if (liveDateTimeTimer !== undefined) {
      clearInterval(liveDateTimeTimer);
    }
    stageObserver?.disconnect();
    fabricCanvas!.dispose();
    window.removeEventListener("hashchange", loadLabelFromUrl);
    window.removeEventListener("beforeunload", warnBeforeUnload);
  });

  $effect(() => {
    fabricCanvas?.setLabelProps(labelProps);
  });

  $effect(() => {
    fabricCanvas?.setPrintheadSize($printerInfo.printheadWidth ?? -1);
  });

  $effect(() => {
    if (currentDialog !== "preview") {
      printNow = false;
    }
  });

  $effect(() => {
    if ($loadedFonts) {
      renderOnFontsChanged();
    }
  });
</script>

<svelte:window bind:innerWidth={windowWidth} onkeydown={onKeyDown} onpaste={onPaste} />

<div class="image-editor">
  <div class="toolbar" role="toolbar" aria-label={$tr("editor.toolbar")}>
    <div class="group">
      <button class="btn btn-secondary" onclick={newLabel} title={$tr("editor.new")} aria-label={$tr("editor.new")}>
        <MdIcon icon="note_add" />
        {$tr("editor.new")}
      </button>
      <button class="btn btn-secondary" onclick={() => (currentDialog = "saved_labels")}>
        <MdIcon icon="sd_storage" />
        {$tr("editor.library")}
      </button>
      <button class="btn btn-secondary" onclick={() => (currentDialog = "saved_labels")} title={$tr("params.saved_labels.save.browser")} aria-label={$tr("params.saved_labels.save.browser")}>
        <MdIcon icon="save" />
        {$tr("params.saved_labels.save.browser")}
      </button>
      <button
        class="btn"
        onclick={() => (currentDialog = "label_props")}
        title={$tr("params.label.menu_title")}
        aria-label={$tr("params.label.menu_title")}>
        <MdIcon icon="settings" />
        <span class="d-none d-xl-inline">{$tr("editor.label")}</span>
      </button>
    </div>

    <div class="group">
      <button
        class="btn"
        disabled={undoState.undoDisabled}
        onclick={() => undo.undo()}
        title={$tr("editor.undo")}
        aria-label={$tr("editor.undo")}>
        <MdIcon icon="undo" />
      </button>
      <button
        class="btn"
        disabled={undoState.redoDisabled}
        onclick={() => undo.redo()}
        title={$tr("editor.redo")}
        aria-label={$tr("editor.redo")}>
        <MdIcon icon="redo" />
      </button>
      <button
        class="btn"
        onclick={clearCanvas}
        title={$tr("editor.clear")}
        aria-label={$tr("editor.clear")}>
        <MdIcon icon="cancel_presentation" />
      </button>
    </div>

    <div class="group">
      <button
        class="btn"
        onclick={() => (currentDialog = "object_picker")}
        title={$tr("editor.objectpicker.title")}
        aria-label={$tr("editor.objectpicker.title")}>
        <MdIcon icon="format_shapes" />
        <MdIcon icon="add" class="d-xl-none" />
        <span class="d-none d-xl-inline">{$tr("editor.insert.object")}</span>
      </button>
      <button
        class="btn"
        onclick={() => (currentDialog = "icon_picker")}
        title={$tr("editor.iconpicker.title")}
        aria-label={$tr("editor.iconpicker.title")}>
        <MdIcon icon="emoji_emotions" />
        <MdIcon icon="add" class="d-xl-none" />
        <span class="d-none d-xl-inline">{$tr("editor.insert.icon")}</span>
      </button>
      <button
        class="btn"
        class:active={csvEnabled}
        onclick={() => (currentDialog = "csv_props")}
        title={$tr("params.csv.title")}
        aria-label={$tr("params.csv.title")}>
        <MdIcon icon="dataset" />
      </button>
    </div>

    <div class="group">
      <button
        class="btn"
        class:active={$appConfig.gridEnabled}
        aria-pressed={!!$appConfig.gridEnabled}
        onclick={toggleGrid}
        title={$tr("editor.grid")}
        aria-label={$tr("editor.grid")}>
        <MdIcon icon="grid_on" />
      </button>
      <button
        class="btn zoom"
        onclick={toggleZoom}
        title={$tr("editor.zoom.fit")}
        aria-label="{$tr('editor.zoom.fit')} ({zoomText})">
        {zoomText}
      </button>
    </div>

    <div class="group actions">
      <button class="btn" onclick={openPreview}>
        <MdIcon icon="visibility" />
        {$tr("editor.preview")}
      </button>
      <button
        class="btn btn-primary"
        title={$tr("editor.print.title")}
        onclick={openPreviewAndPrint}
        disabled={$connectionState !== "connected"}>
        <MdIcon icon="print" />
        {$tr("editor.print")}
      </button>
    </div>
  </div>

  <div class="workspace">
    <div class="stage" bind:this={stage}>
      <div class="canvas-wrapper print-start-{labelProps.printDirection}">
        <canvas bind:this={htmlCanvas}></canvas>
      </div>
      <button class="btn caption" title={$tr("params.label.menu_title")} onclick={() => (currentDialog = "label_props")}>
        <span class="size">{labelProps.width} × {labelProps.height} {$tr(`params.label.${labelProps.unit}`)}</span>
        {#if labelProps.unit !== "px"}
          <span class="px">{pxSize.width} × {pxSize.height} {$tr("params.label.px")}</span>
        {/if}
      </button>
    </div>

    <aside class="inspector" aria-label={$tr("editor.inspector")}>
      {#if selectedCount > 0}
        <div class="selection-actions">
          <button class="btn btn-secondary" onclick={cloneSelected} title={$tr("editor.clone")}>
            <MdIcon icon="content_copy" />
            {$tr("editor.clone")}
          </button>
          <button class="btn btn-secondary delete" onclick={deleteSelected} title={$tr("editor.delete")}>
            <MdIcon icon="delete" />
            {$tr("editor.delete")}
          </button>
        </div>
      {/if}

      <div class="inspector-controls">
        <PdfControls
          canvas={fabricCanvas}
          {selectedObject}
          {selectedCount}
          {editRevision}
          valueUpdated={onPdfPageChanged} />

        {#if selectedObject && selectedCount === 1}
          <GenericObjectParamsControls {selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject}
          <VectorParamsControls {selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof TextboxExt && selectedObject.dateTimeKind}
          <DateTimeParamsControls selectedText={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof fabric.IText}
          <TextParamsControls selectedText={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof QRCode}
          <QrCodeParamsPanel selectedQRCode={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof DataMatrix}
          <DataMatrixParamsPanel selectedDataMatrix={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof ArUcoMarker}
          <ArUcoParamsPanel selectedArUco={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof Barcode}
          <BarcodeParamsPanel selectedBarcode={selectedObject} {editRevision} valueUpdated={controlValueUpdated} />
        {/if}

        {#if selectedObject instanceof QRCode || selectedObject instanceof DataMatrix || selectedObject instanceof Barcode}
          <VariableInsertControl {selectedObject} valueUpdated={controlValueUpdated} />
        {/if}
      </div>

      {#if selectedCount === 0}
        <p class="hint">{$tr("editor.inspector.hint")}</p>
      {/if}
    </aside>
  </div>

  {#if currentDialog === "preview"}
    <PrintPreview
      onClose={() => (currentDialog = "none")}
      canvasCallback={getCanvasForPreview}
      {labelProps}
      {printNow}
      {csvEnabled}
      csvData={$csvData.data}
      getPdfSources={getPdfSourcesForPreview} />
  {:else if currentDialog === "label_props"}
    <LabelPropsEditor onClose={() => (currentDialog = "none")} onChange={onUpdateLabelProps} {labelProps} />
  {:else if currentDialog === "saved_labels"}
    <SavedLabelsMenu
      onClose={() => (currentDialog = "none")}
      {onSave}
      canvas={fabricCanvas!}
      onRequestLabelTemplate={exportCurrentLabel}
      {onLoadRequested}
      {csvEnabled}
      {hasUnsavedChanges} />
  {:else if currentDialog === "csv_props"}
    <CsvControl
      onClose={() => (currentDialog = "none")}
      bind:enabled={csvEnabled}
      onPlaceholderPicked={onCsvPlaceholderPicked} />
  {:else if currentDialog === "icon_picker"}
    <IconPicker onSubmit={onIconPicked} onSubmitSvg={onSvgIconPicked} onClose={() => (currentDialog = "none")} />
  {:else if currentDialog === "object_picker"}
    <ObjectPicker
      onSubmit={onObjectPicked}
      onClose={() => (currentDialog = "none")}
      {labelProps}
      {pdfImageReady}
      canvas={fabricCanvas!}
      onZplObjectsImported={() => {
        undo.push(fabricCanvas!, labelProps);
        editRevision++;
      }}
      onZplLabelSize={(size) => updateDimensions(size.width, size.height, size.unit, labelProps.dpmm)} />
  {/if}
</div>

<style>
  .image-editor {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 0;
    padding: 8px 16px;
    border-bottom: 1px solid var(--nb-line);
  }

  .group {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border-left: 1px solid var(--nb-line-strong);
  }

  .group:first-child {
    padding-left: 0;
    border-left: 0;
  }

  .group.actions {
    margin-left: auto;
    padding-right: 0;
    gap: 8px;
    border-left: 0;
  }

  /* wrapped rows would start with a stray divider */
  @media (max-width: 767.98px) {
    .toolbar {
      gap: 8px;
    }

    .group,
    .group.actions {
      padding: 0;
      border-left: 0;
    }
  }

  .zoom {
    min-width: 56px;
  }

  .workspace {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }

  .stage {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    min-width: 0;
    min-height: 320px;
    padding: 32px 16px 16px;
    background: var(--nb-sunken);
  }

  .canvas-wrapper {
    flex: 0 1 auto;
    min-height: 0;
    max-width: 100%;
    max-height: 60vh;
    overflow: auto;
    /* follows the label's alpha, so round labels cast round shadows */
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5)) drop-shadow(0 12px 24px rgba(0, 0, 0, 0.45));
  }

  .canvas-wrapper.print-start-left {
    border-left: 2px solid var(--nb-print);
  }

  .canvas-wrapper.print-start-top {
    border-top: 2px solid var(--nb-print);
  }

  .canvas-wrapper canvas {
    image-rendering: pixelated;
    display: block;
  }

  .caption {
    flex: 0 0 auto;
    gap: 12px;
  }

  .caption .px {
    color: var(--nb-text-3);
    font-weight: 400;
  }

  .inspector {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px;
    background: var(--nb-card);
    border-top: 1px solid var(--nb-line);
    min-width: 0;
  }

  @media (min-width: 992px) {
    .workspace {
      flex-direction: row;
    }

    .stage {
      flex: 1;
      min-height: 0;
    }

    .canvas-wrapper {
      max-height: 100%;
    }

    .inspector {
      flex: 0 0 304px;
      overflow-y: auto;
      border-top: 0;
      border-left: 1px solid var(--nb-line);
    }
  }

  .selection-actions {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--nb-line);
  }

  /* no rule above nothing (multi-selection) */
  .selection-actions:has(+ .inspector-controls:not(:has(*))) {
    border-bottom: 0;
  }

  .delete {
    --bs-btn-color: var(--nb-text-2);
    --bs-btn-hover-color: #fff;
    --bs-btn-hover-bg: #c4343a;
    --bs-btn-hover-border-color: #c4343a;
    margin-left: auto;
  }

  .inspector-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px;
  }

  .inspector-controls:not(:has(*)) {
    display: none;
  }

  /* Two compact fields per row; wide ones take the whole row. */
  .inspector-controls :global(> .input-group) {
    width: calc(50% - 4px);
  }

  .inspector-controls :global(> .input-group:has(.form-select)),
  .inspector-controls :global(> .input-group.font-size),
  .inspector-controls :global(> .input-group.font-family-picker),
  .inspector-controls :global(> textarea) {
    width: 100%;
  }

  .inspector-controls :global(> textarea) {
    height: 96px;
  }

  .inspector-controls :global(.input-group > .form-control) {
    width: 1%;
    min-width: 0;
  }

  .hint {
    margin: 0;
    color: var(--nb-text-3);
  }
</style>
