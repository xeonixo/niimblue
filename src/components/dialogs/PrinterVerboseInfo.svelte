<script lang="ts">
  import AppModal from "$/components/basic/AppModal.svelte";
  import { heartbeatData, printerClient, printerInfo, printerMeta, rfidInfo } from "$/stores/app";
  import { tr } from "$/utils/i18n";
  import { isB21Pro, isProtocolV5, resolveMaxPrintHeight, resolvePrintheadWidth } from "$/utils/protocol_v5";

  let { show = $bindable() } = $props();
</script>

<AppModal title={$tr("debug.title")} bind:show>
  {#if $printerInfo.protocolVersion !== undefined}
    <p>
      Protocol v{$printerInfo.protocolVersion}{#if isProtocolV5($printerInfo)} (V5: 9-byte PrintStart, 13-byte
        SetPageSize, capabilities 0xAF){/if}{#if isB21Pro($printerInfo, $printerMeta)} · B21 Pro (id 785){/if} ·
      printhead {resolvePrintheadWidth($printerInfo) ?? "?"} dots{#if resolveMaxPrintHeight($printerInfo)}
        · max height {resolveMaxPrintHeight($printerInfo)}{/if}
    </p>
  {/if}
  <h6>Printer info</h6>
  <button class="btn btn-sm btn-secondary" onclick={() => $printerClient.fetchPrinterInfo()}>Update</button>
  <code>
    <pre>{JSON.stringify($printerInfo, null, 2)}</pre>
  </code>

  <h6>RFID info</h6>
  <button class="btn btn-sm btn-secondary" onclick={() => $printerClient.fetchRfidInfo()}>Update</button>
  <code>
    <pre>{JSON.stringify($rfidInfo, null, 2)}</pre>
  </code>

  <h6>Last heartbeat info</h6>
  <code>
    <pre>{JSON.stringify($heartbeatData, null, 2)}</pre>
  </code>

  <h6>Offline model metadata</h6>
  <code>
    <pre>{JSON.stringify($printerMeta, null, 2)}</pre>
  </code>
</AppModal>
