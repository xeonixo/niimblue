<script module lang="ts">
  import type { LabelProps } from "$/types";

  /** "30 × 12 mm"; pixel sized labels are converted by their resolution */
  export const sizeText = (label: LabelProps, lang: string): string => {
    const format = (v: number) =>
      (label.unit === "mm" ? v : v / label.dpmm).toLocaleString(lang, { maximumFractionDigits: 1 });
    return `${format(label.width)} × ${format(label.height)} mm`;
  };
</script>

<script lang="ts">
  import { on } from "svelte/events";
  import type { ExportedLabelTemplate } from "$/types";
  import { tr } from "$/utils/i18n";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import { LabelPropsUtils } from "$/utils/label_props_utils";

  interface Props {
    labels: ExportedLabelTemplate[];
    selectedId?: string;
    lang: string;
    onSelect: (id: string) => void;
    onLoad: (id: string) => void;
    onDelete: (id: string) => void;
    onExport: (id: string) => void;
  }

  let { labels, selectedId, lang, onSelect, onLoad, onDelete, onExport }: Props = $props();

  let deleteId = $state<string>();
  let list = $state<HTMLUListElement>();
  let focusAfterDelete: number | undefined;

  const ratio = (label: LabelProps) => {
    const { width, height } = LabelPropsUtils.sizeToPx(label);
    return width / height;
  };

  const date = (timestamp?: number) =>
    timestamp === undefined
      ? ""
      : new Date(timestamp * 1000).toLocaleDateString(lang, { day: "2-digit", month: "2-digit", year: "numeric" });

  /** Enter loads, Space selects (native click); no other key does anything */
  const onTileKey = (e: KeyboardEvent, id: string) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) {
        onSelect(id);
        onLoad(id);
      }
    }
  };

  const focusOnMount = (node: HTMLElement) => node.focus();

  const cancelDelete = (button: Element) => {
    const actions = button.closest(".actions")!;
    deleteId = undefined;
    requestAnimationFrame(() => actions.querySelector<HTMLElement>(".remove")?.focus());
  };

  /** Escape disarms only. A directly attached listener, so it can stop the dialog from closing */
  const disarmOnEscape = (node: HTMLElement) => ({
    destroy: on(node, "keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        cancelDelete(node);
      }
    }),
  });

  const confirmDelete = (id: string, index: number) => {
    deleteId = undefined;
    focusAfterDelete = index;
    onDelete(id);
  };

  // drop an armed delete when the list changes, and keep keyboard focus in the grid after deleting
  $effect(() => {
    const count = labels.length;
    deleteId = undefined;

    if (focusAfterDelete !== undefined) {
      list?.querySelectorAll<HTMLElement>(".tile-main")[Math.min(focusAfterDelete, count - 1)]?.focus();
      focusAfterDelete = undefined;
    }
  });
</script>

<ul class="grid" bind:this={list}>
  {#each labels as item, idx (item.id)}
    {@const id = item.id!}
    <li class="tile" class:selected={selectedId === id}>
      <button
        type="button"
        class="tile-main"
        aria-pressed={selectedId === id}
        onclick={() => onSelect(id)}
        ondblclick={() => onLoad(id)}
        onkeydown={(e) => onTileKey(e, id)}>
        <span class="well">
          <span
            class="paper print-start-{item.label.printDirection}"
            style="aspect-ratio: {ratio(item.label)}; width: min(100%, calc(96px * {ratio(item.label)}));">
            {#if item.thumbnailBase64}
              <img src={item.thumbnailBase64} alt="" />
            {/if}
          </span>
        </span>
        <span class="title" class:untitled={!item.title} title={item.title}>
          {item.title || $tr("params.saved_labels.untitled")}
        </span>
        {#if item.tags && item.tags.length > 0}
          <span class="tags" aria-label={$tr("params.saved_labels.tags")}>
            {#each item.tags as tag (tag)}
              <span class="chip">{tag}</span>
            {/each}
          </span>
        {/if}
        <span class="meta">
          <span>{sizeText(item.label, lang)}</span>
          <span>{date(item.timestamp)}</span>
        </span>
      </button>

      <div class="actions" class:armed={deleteId === id}>
        {#if deleteId === id}
          <button
            type="button"
            class="action confirm"
            title={$tr("params.label.delete.confirm")}
            aria-label={$tr("params.label.delete.confirm")}
            use:disarmOnEscape
            onclick={() => confirmDelete(id, idx)}>
            <MdIcon icon="delete" />
          </button>
          <button
            type="button"
            class="action"
            title={$tr("params.label.delete.cancel")}
            aria-label={$tr("params.label.delete.cancel")}
            use:focusOnMount
            use:disarmOnEscape
            onclick={(e) => cancelDelete(e.currentTarget)}>
            <MdIcon icon="close" />
          </button>
        {:else}
          <button
            type="button"
            class="action"
            title={$tr("params.saved_labels.save.json")}
            aria-label={$tr("params.saved_labels.save.json")}
            onclick={() => onExport(id)}>
            <MdIcon icon="download" />
          </button>
          <button
            type="button"
            class="action remove"
            title={$tr("params.label.delete")}
            aria-label={$tr("params.label.delete")}
            onclick={() => (deleteId = id)}>
            <MdIcon icon="delete" />
          </button>
        {/if}
      </div>
    </li>
  {/each}
</ul>

<style>
  .grid {
    --action: 32px;
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    align-content: start;
    gap: 12px;
    margin: 0;
    padding: 4px;
    list-style: none;
  }

  .tile {
    position: relative;
    min-width: 0;
    background: var(--nb-card, #19191b);
    border: 1px solid var(--nb-line, rgba(237, 237, 237, 0.08));
    border-radius: var(--nb-radius-card, 12px);
    transition:
      background-color 150ms,
      border-color 150ms;
  }

  .tile:hover {
    background: var(--nb-raised, #232325);
    border-color: var(--nb-line-strong, rgba(237, 237, 237, 0.16));
  }

  .tile.selected {
    border-color: var(--nb-accent, #0b6fe0);
    box-shadow: 0 0 0 2px var(--nb-accent, #0b6fe0);
  }

  button {
    border: 0;
    background: none;
    color: inherit;
  }

  button:focus-visible {
    outline: 2px solid var(--nb-text, #ededed);
    outline-offset: -2px;
  }

  .tile-main {
    display: flex;
    flex-direction: column;
    width: 100%;
    padding: 8px;
    text-align: left;
    border-radius: inherit;
  }

  .well {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 120px;
    padding: 12px;
    background: var(--nb-sunken, #0f0f10);
    border-radius: var(--nb-radius-control, 8px);
    overflow: hidden;
  }

  .paper {
    display: block;
    max-height: 96px;
    background: #fff;
    border-radius: 2px;
  }

  /* shadows, not borders: the print edge must not shrink or cover the label */
  .paper.print-start-left {
    box-shadow: -3px 0 0 var(--nb-print, #ff4646);
  }

  .paper.print-start-top {
    box-shadow: 0 -3px 0 var(--nb-print, #ff4646);
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .title {
    display: block;
    height: var(--action);
    margin-top: 4px;
    padding: 0 4px;
    line-height: var(--action);
    font-weight: 500;
    font-size: 0.875rem;
    color: var(--nb-text, #ededed);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .title.untitled {
    font-weight: 400;
    color: var(--nb-text-3, #85858b);
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px 4px 0;
  }

  .chip {
    padding: 0 6px;
    font-size: 0.6875rem;
    line-height: 20px;
    color: var(--nb-text-2, #a1a1a6);
    background: var(--nb-sunken, #0f0f10);
    border-radius: 999px;
  }

  .meta {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 0 4px;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--nb-text-2, #a1a1a6);
    white-space: nowrap;
  }

  /* the actions sit in the title row, below the well: they never cover the label */
  .actions {
    position: absolute;
    top: 133px;
    right: 8px;
    display: flex;
    opacity: 0;
    transition: opacity 150ms;
  }

  .tile:hover .actions,
  .tile:focus-within .actions,
  .actions.armed {
    opacity: 1;
  }

  .tile:hover .title,
  .tile:focus-within .title {
    padding-right: calc(var(--action) * 2 + 4px);
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--action);
    height: var(--action);
    padding: 0;
    font-size: 12px; /* MdIcon is 1.5em = 18px */
    color: var(--nb-text-2, #a1a1a6);
    border-radius: var(--nb-radius-control, 8px);
  }

  .action:hover {
    color: var(--nb-text, #ededed);
    background: var(--nb-raised-hover, #2c2c2f);
  }

  .action.remove:hover {
    color: var(--nb-danger, #e5484d);
  }

  .action.confirm,
  .action.confirm:hover {
    color: #fff;
    background: var(--nb-danger, #e5484d);
  }

  @media (hover: none), (pointer: coarse) {
    .grid {
      --action: 40px;
    }

    .actions {
      opacity: 1;
    }

    .tile .title {
      padding-right: calc(var(--action) * 2 + 4px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile,
    .actions {
      transition: none;
    }
  }
</style>
