<script lang="ts">
  import AppModal from "$/components/basic/AppModal.svelte";
  import { DPI_DPMM } from "$/defaults";
  import { cloudTemplateLoadRequest, printerInfo, printerMeta } from "$/stores/app";
  import { tr } from "$/utils/i18n";
  import { LabelPropsUtils } from "$/utils/label_props_utils";
  import {
    niimbotCloudLogin,
    niimbotCloudMyTemplates,
    niimbotIndustryTemplates,
    niimbotTemplateToExported,
    type NiimbotCloudTemplate,
  } from "$/utils/niimbot_cloud";
  import { Toasts } from "$/utils/toasts";

  let { show = $bindable() } = $props();
  let mode = $state<"mine" | "public">("mine");
  let account = $state("");
  let password = $state("");
  let token = $state<string>();
  let templates = $state<NiimbotCloudTemplate[]>([]);
  let busy = $state(false);
  let loadingId = $state<number>();
  let publicWidth = $state(50);
  let publicHeight = $state(30);
  let publicPage = $state(0);
  let publicHasMore = $state(false);
  const PUBLIC_PAGE_SIZE = 50;

  const loginAndFetch = async () => {
    if (!account || !password) {
      return;
    }

    busy = true;

    try {
      token = await niimbotCloudLogin(account, password);
      templates = await niimbotCloudMyTemplates(token);
      Toasts.message($tr("cloud_templates.fetched").replace("{count}", String(templates.length)));
    } catch (e) {
      Toasts.error(e);
    }

    busy = false;
  };

  const fetchPublic = async (append = false) => {
    if (!publicWidth || !publicHeight) {
      return;
    }

    const page = append ? publicPage + 1 : 1;
    busy = true;

    try {
      const fetched = await niimbotIndustryTemplates(publicWidth, publicHeight, page, PUBLIC_PAGE_SIZE);
      publicPage = page;
      publicHasMore = fetched.length === PUBLIC_PAGE_SIZE;
      templates = append ? [...templates, ...fetched] : fetched;
      if (!append) {
        Toasts.message($tr("cloud_templates.fetched").replace("{count}", String(templates.length)));
      }
    } catch (e) {
      Toasts.error(e);
    }

    busy = false;
  };

  const loadTemplate = async (template: NiimbotCloudTemplate) => {
    loadingId = template.id;

    try {
      const dpmm = DPI_DPMM[LabelPropsUtils.getDpi($printerInfo, $printerMeta)];
      const exported = await niimbotTemplateToExported(template, dpmm);
      cloudTemplateLoadRequest.set(exported);
      show = false;
    } catch (e) {
      Toasts.error(e);
    }

    loadingId = undefined;
  };

  const switchMode = (next: "mine" | "public") => {
    mode = next;
    templates = [];
    token = undefined;
    publicPage = 0;
    publicHasMore = false;
  };
</script>

<AppModal title={$tr("cloud_templates.title")} bind:show>
  <div class="btn-group btn-group-sm mb-3" role="group">
    <button class="btn {mode === 'mine' ? 'btn-secondary' : 'btn-outline-secondary'}" onclick={() => switchMode("mine")}>
      {$tr("cloud_templates.mine")}
    </button>
    <button class="btn {mode === 'public' ? 'btn-secondary' : 'btn-outline-secondary'}" onclick={() => switchMode("public")}>
      {$tr("cloud_templates.public")}
    </button>
  </div>

  {#if mode === "public"}
    <div class="input-group input-group-sm mb-2">
      <span class="input-group-text">{$tr("cloud_templates.width")}</span>
      <input class="form-control" type="number" min="1" bind:value={publicWidth} />
      <span class="input-group-text">{$tr("cloud_templates.height")}</span>
      <input class="form-control" type="number" min="1" bind:value={publicHeight} />
      <span class="input-group-text">mm</span>
    </div>
    <button class="btn btn-secondary btn-sm mb-3" disabled={busy} onclick={() => fetchPublic()}>
      {$tr("cloud_templates.fetch")}
    </button>
  {:else if !token}
    <div class="mb-2">{$tr("cloud_templates.help")}</div>
    <div class="input-group input-group-sm mb-2">
      <span class="input-group-text">{$tr("cloud_templates.account")}</span>
      <input class="form-control" type="text" bind:value={account} autocomplete="username" />
    </div>
    <div class="input-group input-group-sm mb-3">
      <span class="input-group-text">{$tr("cloud_templates.password")}</span>
      <input class="form-control" type="password" bind:value={password} autocomplete="current-password" />
    </div>
    <button class="btn btn-secondary btn-sm" disabled={busy} onclick={loginAndFetch}>
      {$tr("cloud_templates.login")}
    </button>
  {/if}

  {#if templates.length === 0 && (mode === "public" || token)}
    <div>{$tr("cloud_templates.empty")}</div>
  {:else if templates.length > 0}
    <div class="list-group">
      {#each templates as template (template.id)}
        <button
          class="list-group-item list-group-item-action d-flex justify-content-between align-items-center"
          disabled={loadingId !== undefined}
          onclick={() => loadTemplate(template)}>
          <span>
            {template.name}
            <span class="text-secondary">({template.width}×{template.height} mm)</span>
          </span>
          {#if loadingId === template.id}
            <span class="spinner-border spinner-border-sm" role="status"></span>
          {/if}
        </button>
      {/each}
    </div>
    {#if mode === "public" && publicHasMore}
      <button class="btn btn-outline-secondary btn-sm mt-2" disabled={busy} onclick={() => fetchPublic(true)}>
        {$tr("cloud_templates.load_more")}
      </button>
    {/if}
  {/if}
</AppModal>
