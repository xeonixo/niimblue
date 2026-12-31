<script lang="ts">
  import type { LabelProps } from "$/types";
  import { DPI_DPMM } from "$/defaults";
  import { tr } from "$/utils/i18n";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import { browserInfo } from "$/utils/browser.svelte";
  import ModalBackdrop from "$/components/basic/ModalBackdrop.svelte";

  interface Props {
    onItemSelected: (index: number) => void;
    onItemDelete: (index: number) => void;
    onItemExport: (index: number) => void;
    presets: LabelProps[];
    selectedIndex?: number;
    class?: string;
  }

  let {
    class: className = "",
    onItemDelete,
    onItemExport,
    onItemSelected,
    presets,
    selectedIndex = -1,
  }: Props = $props();

  let deleteIndex = $state<number>(-1);
  let menuIndex = $state<number>(-1);
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const scaleDimensions = (preset: LabelProps): { width: number; height: number } => {
    const scaleFactor = Math.min(100 / preset.width, 100 / preset.height);
    return {
      width: Math.round(preset.width * scaleFactor),
      height: Math.round(preset.height * scaleFactor),
    };
  };

  // built-in presets were saved with their size as title: show those like untitled ones
  const userTitle = (preset: LabelProps) =>
    /^[\d.]+x[\d.]+mm( \d+dpi)?$/.test(preset.title ?? "") ? "" : preset.title;

  const deleteConfirmed = (e: Event, idx: number) => {
    e.stopPropagation();
    deleteIndex = -1;
    menuIndex = -1;
    onItemDelete(idx);
  };

  const deleteRejected = (e: Event) => {
    e.stopPropagation();
    deleteIndex = -1;
  };

  const deleteRequested = (e: Event, idx: number) => {
    e.stopPropagation();
    deleteIndex = idx;
  };

  const exportRequested = (e: Event, idx: number) => {
    e.stopPropagation();
    menuIndex = -1;
    onItemExport(idx);
  };

  const startLongPress = (e: TouchEvent, idx: number) => {
    if (!browserInfo.isMobile) return;

    longPressTimer = setTimeout(() => {
      menuIndex = idx;
    }, 500);
  };

  const cancelLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const closeMenu = () => {
    menuIndex = -1;
    deleteIndex = -1;
  };
</script>

<div class="preset-browser {className}">
  <div class="preset-list overflow-y-auto d-flex p-2 gap-1 flex-wrap align-content-start">
    {#each presets as item, idx (item)}
      <div class="tile" class:selected={selectedIndex === idx} class:confirming={deleteIndex === idx}>
        <button
          type="button"
          class="btn card-wrapper"
          aria-pressed={selectedIndex === idx}
          oncontextmenu={(e) => e.preventDefault()}
          onclick={() => onItemSelected(idx)}
          ontouchstart={(e) => startLongPress(e, idx)}
          ontouchend={cancelLongPress}
          ontouchmove={cancelLongPress}
          ontouchcancel={cancelLongPress}>
          <span class="paper-area">
            <span
              class="paper print-start-{item.printDirection}"
              style="width: {scaleDimensions(item).width}%; height: {scaleDimensions(item).height}%;"></span>
          </span>
          <span class="name" title={userTitle(item)}>
            {#if userTitle(item)}
              {item.title}
            {:else}
              {item.width} × {item.height} {$tr(`params.label.${item.unit}`)}
            {/if}
          </span>
          {#if item.unit === "mm" && item.dpmm !== DPI_DPMM[203]}
            <span class="name dpi">{Math.round(item.dpmm * 25.4)} dpi</span>
          {/if}
        </button>

        {#if !browserInfo.isMobile}
          <div class="buttons">
            <button
              class="btn"
              onclick={(e) => exportRequested(e, idx)}
              title={$tr("params.label.export")}
              aria-label={$tr("params.label.export")}>
              <MdIcon icon="download" />
            </button>

            {#if deleteIndex === idx}
              <button
                class="btn btn-danger"
                onclick={(e) => deleteConfirmed(e, idx)}
                title={$tr("params.label.delete.confirm")}
                aria-label={$tr("params.label.delete.confirm")}>
                <MdIcon icon="delete" />
              </button>
              <button
                class="btn"
                onclick={(e) => deleteRejected(e)}
                title={$tr("params.label.delete.cancel")}
                aria-label={$tr("params.label.delete.cancel")}>
                <MdIcon icon="close" />
              </button>
            {:else}
              <button
                class="btn"
                onclick={(e) => deleteRequested(e, idx)}
                title={$tr("params.label.delete")}
                aria-label={$tr("params.label.delete")}>
                <MdIcon icon="delete" />
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if browserInfo.isMobile && menuIndex >= 0}
    <div class="popup-layer">

      <ModalBackdrop onClicked={closeMenu}/>

      <div class="popup border shadow">
        <button class="btn w-100" onclick={(e) => exportRequested(e, menuIndex)}>
          <MdIcon icon="download" />
          {$tr("params.label.export")}
        </button>

        {#if deleteIndex === menuIndex}
          <button class="btn w-100 text-danger" onclick={(e) => deleteConfirmed(e, menuIndex)}>
            <MdIcon icon="delete" /> {$tr("params.label.delete.confirm")}
          </button>
          <button class="btn w-100" onclick={deleteRejected}>
            <MdIcon icon="close" /> {$tr("params.label.delete.cancel")}
          </button>
        {:else}
          <button class="btn w-100 text-danger" onclick={(e) => deleteRequested(e, menuIndex)}>
            <MdIcon icon="delete" /> {$tr("params.label.delete")}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .preset-browser {
    max-width: 100%;
    min-height: 120px;
    max-height: 272px;
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    background: var(--nb-sunken);
    border: 1px solid var(--nb-line);
    border-radius: var(--nb-radius-card);
  }

  .preset-list {
    width: 100%;
    min-height: 0;
    max-height: 270px;
  }

  .tile {
    position: relative;
    width: 112px;
  }

  .card-wrapper {
    width: 100%;
    height: 120px;
    flex-direction: column;
    justify-content: flex-start;
    gap: 0;
    padding: 8px;
  }

  .tile.selected .card-wrapper {
    background: var(--nb-accent-soft);
    border-color: var(--nb-focus);
  }

  .paper-area {
    width: 96px;
    height: 64px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .paper {
    display: block;
    background: white;
  }

  .paper.print-start-left {
    border-left: 2px solid var(--nb-print);
  }

  .paper.print-start-top {
    border-top: 2px solid var(--nb-print);
  }

  .name {
    width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
    font-weight: 400;
    color: var(--nb-text-2);
  }

  .name.dpi {
    color: var(--nb-text-3);
    line-height: 16px;
  }

  /* Actions sit over the paper's corner, never over the name. */
  .buttons {
    position: absolute;
    top: 4px;
    right: 4px;
    display: flex;
    background: var(--nb-raised);
    border: 1px solid var(--nb-line-strong);
    border-radius: var(--nb-radius-control);
    opacity: 0;
    transition: opacity 0.15s var(--nb-ease);
  }

  .tile:hover .buttons,
  .tile:focus-within .buttons,
  .tile.confirming .buttons {
    opacity: 1;
  }

  .buttons .btn {
    min-width: 28px;
    min-height: 28px;
    padding: 0;
  }

  .popup-layer {
    position: absolute;
    inset: 0;
    z-index: 10;
    pointer-events: none;
  }

  .popup {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    min-width: 160px;
    background: var(--nb-raised);
    border-radius: var(--nb-radius-card);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    pointer-events: auto;
  }
</style>
