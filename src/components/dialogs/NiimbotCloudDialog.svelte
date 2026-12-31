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
  let search = $state("");
  const PUBLIC_PAGE_SIZE = 50;

  const filteredTemplates = $derived(
    search.trim()
      ? templates.filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()))
      : templates,
  );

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
    search = "";
  };
</script>

<AppModal title={$tr("cloud_templates.title")} bind:show size="lg" tall>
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
    <div class="input-group input-group-sm mb-2">
      <input class="form-control" type="search" placeholder={$tr("cloud_templates.search")} bind:value={search} />
    </div>
    {#if filteredTemplates.length === 0}
      <div>{$tr("cloud_templates.no_results")}</div>
    {:else}
      <div class="row g-2 overflow-auto" style="max-height: 60vh">
        {#each filteredTemplates as template (template.id)}
          {@const thumb = template.thumbnail ?? template.previewImage}
          <div class="col-6 col-md-4">
            <button
              class="card h-100 text-start p-0 text-bg-dark border-secondary overflow-hidden"
              disabled={loadingId !== undefined}
              onclick={() => loadTemplate(template)}>
              {#if thumb}
                <img
                  src={thumb}
                  alt=""
                  loading="lazy"
                  class="card-img-top bg-white"
                  style="display: block; width: 100%; height: 120px; object-fit: contain"
                  onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} />
              {/if}
              <div class="card-body p-2 d-flex align-items-start justify-content-between gap-2">
                <span>
                  <span class="d-block text-truncate small fw-semibold">
                    {template.name}
                    {#if template.hasVipRes}
                      <span class="badge text-bg-warning text-dark ms-1">{$tr("cloud_templates.vip")}</span>
                    {/if}
                  </span>
                  <span class="text-secondary small">{template.width}×{template.height} mm</span>
                </span>
                {#if loadingId === template.id}
                  <span class="spinner-border spinner-border-sm" role="status"></span>
                {/if}
              </div>
            </button>
          </div>
        {/each}
      </div>
    {/if}
    {#if mode === "public" && publicHasMore}
      <button class="btn btn-outline-secondary btn-sm mt-2" disabled={busy} onclick={() => fetchPublic(true)}>
        {$tr("cloud_templates.load_more")}
      </button>
    {/if}
  {/if}
</AppModal>
