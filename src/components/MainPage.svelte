<script lang="ts">
  import { onMount } from "svelte";
  import BrowserWarning from "$/components/basic/BrowserWarning.svelte";
  import LabelDesigner from "$/components/LabelDesigner.svelte";
  import PrinterConnector from "$/components/PrinterConnector.svelte";
  import { locale, locales, tr } from "$/utils/i18n";
  import DebugStuff from "$/components/dialogs/DebugStuff.svelte";
  import ChangelogDialog from "$/components/dialogs/ChangelogDialog.svelte";
  import { checkForUpdates, updateInfo } from "$/utils/update.svelte";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import AppPrompt from "$/components/dialogs/AppPrompt.svelte";
  import AppConfirm from "$/components/dialogs/AppConfirm.svelte";
  import LabelRfidIdentifier from "$/components/LabelRfidIdentifier.svelte";
  import NiimbotCloudDialog from "$/components/dialogs/NiimbotCloudDialog.svelte";
  import PlatformBleDevicePicker from "$platform/BleDevicePicker.svelte";
  import PlatformSerialDevicePicker from "$platform/SerialDevicePicker.svelte";
  import { isStandaloneApp } from "$/utils/browser.svelte";

  // eslint-disable-next-line no-undef
  const appCommit = __APP_COMMIT__;
  // eslint-disable-next-line no-undef
  const appVersion = __APP_VERSION__;
  // eslint-disable-next-line no-undef
  const appReleaseTag = __APP_RELEASE_TAG__;
  // eslint-disable-next-line no-undef
  const buildDate = __BUILD_DATE__;

  const isStandalone = isStandaloneApp();

  let cloudDialogShow = $state<boolean>(false);
  let debugStuffShow = $state<boolean>(false);
  let changelogShow = $state<boolean>(false);

  onMount(() => {
    if (appVersion) {
      checkForUpdates(appVersion, appReleaseTag);
    }
  });
</script>

<div class="app">
  <header class="app-header">
    <h1 class="wordmark">
      <span class="niim">Niim</span><span class="blue">Blue{isStandalone ? "s" : ""}</span>
    </h1>
    <div class="header-actions">
      <button
        class="btn"
        title={$tr("cloud_templates.title")}
        aria-label={$tr("cloud_templates.title")}
        onclick={() => (cloudDialogShow = true)}>
        <MdIcon icon="cloud_download" />
        <span class="d-none d-lg-inline">{$tr("cloud_templates.title")}</span>
      </button>
      <LabelRfidIdentifier />
      <PrinterConnector />
    </div>
  </header>

  <BrowserWarning />

  <main class="app-main">
    <LabelDesigner />
  </main>

  <footer class="app-footer">
    <select class="form-select form-select-sm language" aria-label="Language" bind:value={$locale}>
      {#each Object.entries(locales) as [key, name] (key)}
        <option value={key}>{name}</option>
      {/each}
    </select>
    <span>
      {#if appVersion}
        <a href="https://github.com/MultiMote/niimblue/releases/tag/{appReleaseTag || appVersion}">
          {appVersion}
        </a>
        {#if updateInfo.updateAvailable}
          <button
            class="btn text-warning footer-btn"
            title={$tr("main.changelog.new_version")}
            aria-label={$tr("main.changelog.new_version")}
            onclick={() => (changelogShow = true)}>
            <MdIcon icon="new_releases" />
          </button>
        {/if}
      {:else if appCommit}
        <a href="https://github.com/MultiMote/niimblue/commit/{appCommit}">
          {appCommit.slice(0, 6)}
        </a>
      {/if}
      {$tr("main.built")}
      {buildDate}
    </span>
    <a href="https://github.com/MultiMote/niimblue">{$tr("main.code")}</a>
    <button class="btn footer-btn" title={$tr("debug.title")} aria-label={$tr("debug.title")} onclick={() => (debugStuffShow = true)}>
      <MdIcon icon="bug_report" />
    </button>
  </footer>
</div>

{#if cloudDialogShow}
  <NiimbotCloudDialog bind:show={cloudDialogShow} />
{/if}

{#if debugStuffShow}
  <DebugStuff bind:show={debugStuffShow} />
{/if}

{#if changelogShow}
  <ChangelogDialog bind:show={changelogShow} currentVersion={appVersion} />
{/if}

<AppPrompt />

<AppConfirm />

<PlatformBleDevicePicker />

<PlatformSerialDevicePicker />

<style>
  .app {
    display: flex;
    flex-direction: column;
    /* the narrow layout always scrolls, so the scrollbar never comes and goes and shifts the page */
    min-height: calc(100dvh + 1px);
  }

  @media (min-width: 992px) {
    .app {
      height: 100dvh;
      min-height: 520px;
    }
  }

  .app-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 56px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--nb-line);
  }

  .wordmark {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    line-height: 1;
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .app-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }

  .app-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 4px 16px;
    padding: 2px 16px;
    border-top: 1px solid var(--nb-line);
    font-size: 12px;
    color: var(--nb-text-3);
  }

  .app-footer a {
    color: inherit;
    text-decoration: none;
  }

  .app-footer a:hover {
    color: var(--nb-text);
  }

  .language {
    width: auto;
    margin-right: auto;
    border-color: transparent;
    background-color: transparent;
    color: var(--nb-text-2);
    min-height: 28px;
    font-size: 12px;
  }

  .footer-btn {
    min-height: 28px;
    min-width: 28px;
    padding: 0;
    color: var(--nb-text-3);
  }

  .niim {
    color: #ff5349;
  }

  .blue {
    color: #0b7eff;
  }
</style>
