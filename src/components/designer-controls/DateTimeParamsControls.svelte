<script lang="ts">
  import { tr } from "$/utils/i18n";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import { TextboxExt } from "$/fabric-object/textbox-ext";
  import {
    dateTimeFormatsForKind,
    defaultDateTimeFormat,
    formatForInput,
    defaultTimeZone,
    parseDateTimeInput,
    TIME_ZONES,
    type DateTimeKind,
  } from "$/utils/datetime";

  interface Props {
    selectedText: TextboxExt;
    editRevision: number;
    valueUpdated: () => void;
  }

  let { selectedText, editRevision, valueUpdated }: Props = $props();

  const kind = $derived(selectedText.dateTimeKind ?? "date");
  const formats = $derived(dateTimeFormatsForKind(kind));
  const inputType = $derived(kind === "date" ? "date" : kind === "time" ? "time" : "datetime-local");
  const fixedValue = $derived.by(() => {
    if (selectedText.dateTimeValue) {
      const parsed = new Date(selectedText.dateTimeValue);
      if (!Number.isNaN(parsed.getTime())) {
        return formatForInput(parsed, kind, selectedText.dateTimeZone);
      }
    }
    return "";
  });

  const apply = () => {
    selectedText.refreshDateTime();
    valueUpdated();
  };

  const onKindChange = (e: Event) => {
    const next = (e.currentTarget as HTMLSelectElement).value as DateTimeKind;
    selectedText.set({ dateTimeKind: next, dateTimeFormat: defaultDateTimeFormat(next) });
    apply();
  };

  const onLiveChange = (e: Event) => {
    selectedText.set({ dateTimeLive: (e.currentTarget as HTMLInputElement).checked });
    apply();
  };

  const onValueChange = (e: Event) => {
    const parsed = parseDateTimeInput((e.currentTarget as HTMLInputElement).value, kind, selectedText.dateTimeZone);
    selectedText.set({ dateTimeValue: parsed ? parsed.toISOString() : undefined });
    apply();
  };

  const onFormatChange = (e: Event) => {
    selectedText.set({ dateTimeFormat: (e.currentTarget as HTMLSelectElement).value });
    apply();
  };

  const onTimeZoneChange = (e: Event) => {
    const value = (e.currentTarget as HTMLSelectElement).value;
    selectedText.set({ dateTimeZone: value === "" ? undefined : value });
    apply();
  };
</script>

<!-- Fix component not updating when selectedText changes. I didn't find a better way to do this. -->
<input type="hidden" value={editRevision} />

<h2 class="nb-heading">{$tr("params.datetime.title")}</h2>

<div class="input-group input-group-sm flex-nowrap">
  <span class="input-group-text" title={$tr("params.datetime.kind")}><MdIcon icon="event" /></span>
  <select class="form-select" value={kind} onchange={onKindChange} aria-label={$tr("params.datetime.kind")}>
    <option value="date">{$tr("params.datetime.kind.date")}</option>
    <option value="datetime">{$tr("params.datetime.kind.datetime")}</option>
    <option value="time">{$tr("params.datetime.kind.time")}</option>
  </select>
</div>

<div class="input-group input-group-sm flex-nowrap">
  <span class="input-group-text" title={$tr("params.datetime.format")}><MdIcon icon="format_list_numbered" /></span>
  <select
    class="form-select"
    value={selectedText.dateTimeFormat ?? defaultDateTimeFormat(kind)}
    onchange={onFormatChange}
    aria-label={$tr("params.datetime.format")}>
    {#each formats as format (format.id)}
      <option value={format.id}>{format.label}</option>
    {/each}
  </select>
</div>

<div class="input-group input-group-sm flex-nowrap">
  <span class="input-group-text" title={$tr("params.datetime.timezone")}><MdIcon icon="schedule" /></span>
  <select
    class="form-select"
    value={selectedText.dateTimeZone ?? defaultTimeZone()}
    onchange={onTimeZoneChange}
    aria-label={$tr("params.datetime.timezone")}>
    {#each TIME_ZONES as timeZone (timeZone.id)}
      <option value={timeZone.id}>{timeZone.id === "" ? $tr("params.datetime.timezone.local") : timeZone.label}</option>
    {/each}
  </select>
</div>

<label class="form-check form-switch">
  <input
    class="form-check-input"
    type="checkbox"
    checked={selectedText.dateTimeLive}
    onchange={onLiveChange}
    aria-label={$tr("params.datetime.live")} />
  <span class="form-check-label">{$tr("params.datetime.live")}</span>
</label>

<div class="input-group input-group-sm flex-nowrap">
  <span class="input-group-text" title={$tr("params.datetime.value")}><MdIcon icon="calendar_month" /></span>
  <input
    class="form-control"
    type={inputType}
    value={fixedValue}
    disabled={selectedText.dateTimeLive}
    onchange={onValueChange}
    aria-label={$tr("params.datetime.value")} />
</div>
