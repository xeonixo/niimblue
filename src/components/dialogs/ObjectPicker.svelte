<script lang="ts">
  import { type LabelUnit, type LabelProps, type OjectType } from "$/types";
  import { tr } from "$/utils/i18n";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import ZplDialog from "$/components/dialogs/ZplDialog.svelte";
  import PdfImportButton from "$/components/designer-controls/PdfImportButton.svelte";
  import AppModal from "$/components/basic/AppModal.svelte";
  import type { CustomCanvas } from "$/fabric-object/custom_canvas";
  import type { PdfImage } from "$/fabric-object/pdf";

  interface Props {
    canvas: CustomCanvas;
    labelProps: LabelProps;
    onSubmit: (i: OjectType) => void;
    pdfImageReady: (img: PdfImage) => void;
    onZplObjectsImported?: () => void;
    onZplLabelSize?: (size: { width: number; height: number, unit: LabelUnit }) => void;
    onClose?: () => void;
  }

  let { onSubmit, labelProps, pdfImageReady, canvas, onZplObjectsImported, onZplLabelSize, onClose }: Props = $props();
  let modalRef: AppModal;
  let zplDialogOpen = $state(false);

  const onClick = (i: OjectType) => {
    modalRef.hide();
    onSubmit(i);
  };

  const pdfReady = (img: PdfImage) => {
    modalRef.hide();
    pdfImageReady(img);
  };
</script>

<AppModal title={$tr("editor.objectpicker.title")} {onClose} bind:this={modalRef}>
  <div class="object-grid">
  <button class="btn btn-secondary" onclick={() => onClick("text")}>
    <MdIcon icon="title" />
    {$tr("editor.objectpicker.text")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("line")}>
    <MdIcon icon="remove" />
    {$tr("editor.objectpicker.line")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("rectangle")}>
    <MdIcon icon="crop_square" />
    {$tr("editor.objectpicker.rectangle")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("circle")}>
    <MdIcon icon="radio_button_unchecked" />
    {$tr("editor.objectpicker.circle")}
  </button>

  <button class="btn btn-secondary" onclick={() => onClick("image")}>
    <MdIcon icon="image" />
    {$tr("editor.objectpicker.image")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("qrcode")}>
    <MdIcon icon="qr_code_2" />
    {$tr("editor.objectpicker.qrcode")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("datamatrix")}>
    <MdIcon icon="qr_code" />
    {$tr("editor.objectpicker.datamatrix")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("aruco")}>
    <MdIcon icon="grid_on" />
    {$tr("editor.objectpicker.aruco")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("barcode")}>
    <MdIcon icon="view_week" />
    {$tr("editor.objectpicker.barcode")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("date")}>
    <MdIcon icon="calendar_month" />
    {$tr("editor.objectpicker.date")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("datetime")}>
    <MdIcon icon="event_note" />
    {$tr("editor.objectpicker.datetime")}
  </button>
  <button class="btn btn-secondary" onclick={() => onClick("time")}>
    <MdIcon icon="schedule" />
    {$tr("editor.objectpicker.time")}
  </button>

  <button class="btn btn-secondary" type="button" onclick={() => (zplDialogOpen = true)} title={$tr("editor.import.zpl")}>
    <MdIcon icon="code" />
    {$tr("editor.import.zpl")}
  </button>
  <PdfImportButton {labelProps} onImageReady={pdfReady} />
  </div>
</AppModal>

{#if zplDialogOpen}
  <ZplDialog
    {canvas}
    onObjectsImported={onZplObjectsImported}
    onLabelSize={onZplLabelSize}
    onClose={() => (zplDialogOpen = false)} />
{/if}

<style>
  .object-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: 8px;
  }

  .object-grid :global(.btn) {
    flex-direction: column;
    min-height: 72px;
    gap: 8px;
  }
</style>
