import { get, readable, writable } from "svelte/store";
import {
  AppConfigSchema,
  CsvParamsSchema,
  LabelPropsSchema,
  UserFontSchema,
  UserIconSchema,
  type CsvParams,
  type UserFont,
  type UserIcon,
  type AppConfig,
  type AutomationProps,
  type ConnectionState,
  type ConnectionType,
  type ExportedLabelTemplate,
  type LabelProps,
} from "$/types";
import {
  CombinedRfidInfo,
  RequestCommandId,
  ResponseCommandId,
  Utils,
  type HeartbeatData,
  type NiimbotAbstractClient,
  type PrinterInfo,
  type PrinterModelMeta,
  createPrinterInfo,
} from "@mmote/niimbluelib";
import { LocalStoragePersistence, writablePersisted } from "$/utils/persistence";
import { LabelPropsUtils } from "$/utils/label_props_utils";
import { createPlatformClient } from "$platform";
import { APP_CONFIG_DEFAULTS, CSV_DEFAULT, DEFAULT_LABEL_PRESETS, OBJECT_DEFAULTS_TEXT } from "$/defaults";
import z from "zod";
import { FileUtils } from "$/utils/file_utils";

export const fontCache = writable<string[]>([OBJECT_DEFAULTS_TEXT.fontFamily]);
export const appConfig = writablePersisted<AppConfig>("config", AppConfigSchema, APP_CONFIG_DEFAULTS);
export const userIcons = writablePersisted<UserIcon[]>("user_icons", z.array(UserIconSchema), []);
export const userFonts = writablePersisted<UserFont[]>("user_fonts", z.array(UserFontSchema), []);
export const loadedFonts = writable<FontFace[]>([]);

export const connectionState = writable<ConnectionState>("disconnected");
export const connectedPrinterName = writable<string>("");
export const printerClient = writable<NiimbotAbstractClient>();
export const heartbeatData = writable<HeartbeatData>();
export const printerInfo = writable<PrinterInfo>(createPrinterInfo()); // todo: make undefined when not connected
export const rfidInfo = writable<CombinedRfidInfo>({});
export const printerMeta = writable<PrinterModelMeta | undefined>();
export const heartbeatFails = writable<number>(0);
export const csvData = writablePersisted<CsvParams>("csv_params", CsvParamsSchema, { data: CSV_DEFAULT });
export const labelPresets = writablePersisted<LabelProps[]>(
  "label_presets",
  z.array(LabelPropsSchema),
  DEFAULT_LABEL_PRESETS,
  (v) => v.length === 0,
);
export const labelPropsUpdateRequest = writable<Partial<LabelProps> | null>(null);
export const cloudTemplateLoadRequest = writable<ExportedLabelTemplate | null>(null);

userFonts.subscribe(FileUtils.loadFonts);

export const automation = readable<AutomationProps | undefined>(
  (() => {
    try {
      return LocalStoragePersistence.loadAutomation() ?? undefined;
    } catch (e) {
      console.error(e);
    }
    return undefined;
  })(),
);

export const initClient = (connectionType: ConnectionType) => {
  printerClient.update((prevClient: NiimbotAbstractClient) => {
    let newClient: NiimbotAbstractClient = prevClient;

    if (connectionType !== prevClient?.getType()) {
      if (prevClient !== undefined) {
        prevClient.disconnect();
      }

      const c = createPlatformClient(connectionType);

      if (!c) {
        throw new Error("Unable to create client");
      }

      newClient = c;

      const conf = get(appConfig);

      if (conf.packetIntervalMs !== undefined) {
        newClient.setPacketInterval(conf.packetIntervalMs);
      }

      newClient.on("packetsent", (e) => {
        console.log(`>> ${Utils.bufToHex(e.packet.toBytes())} (${RequestCommandId[e.packet.command]})`);
      });

      newClient.on("packetreceived", (e) => {
        console.log(`<< ${Utils.bufToHex(e.packet.toBytes())} (${ResponseCommandId[e.packet.command]})`);
      });

      newClient.on("connect", (e) => {
        heartbeatFails.set(0);
        connectionState.set("connected");
        connectedPrinterName.set(e.info.deviceName ?? "unknown");
      });

      // Apply printer/RFID-derived label settings (DPI, direction, paper
      // size/type) once per distinct value, so manual edits survive refreshes.
      let lastAutoLabelKey: string | null = null;
      const applyAutoLabelProps = (rfid?: CombinedRfidInfo) => {
        const partial = LabelPropsUtils.autoFromPrinter(get(printerInfo), get(printerMeta), rfid ?? get(rfidInfo));

        if (Object.keys(partial).length === 0) {
          return;
        }

        const key = JSON.stringify(partial);

        if (key === lastAutoLabelKey) {
          return;
        }

        lastAutoLabelKey = key;
        console.info("[auto-label] applying printer/RFID-derived label settings:", partial);
        labelPropsUpdateRequest.set(partial);
      };

      newClient.on("printerinfofetched", (e) => {
        printerInfo.set(e.info);
        printerMeta.set(newClient.getModelMetadata());
        applyAutoLabelProps();
      });

      newClient.on("disconnect", () => {
        lastAutoLabelKey = null;
        connectionState.set("disconnected");
        connectedPrinterName.set("");
        printerInfo.set(createPrinterInfo());
        printerMeta.set(undefined);
        rfidInfo.set({});
      });

      newClient.on("heartbeat", (e) => {
        heartbeatFails.set(0);
        heartbeatData.set(e.data);
      });

      newClient.on("rfidinfofetched", (e) => {
        console.info(
          "[auto-label] rfidinfofetched:",
          e.info.paperInfo,
          "barcode:",
          e.info.labelRfidInfo?.barCode,
          "type:",
          e.info.labelRfidInfo?.consumablesType,
        );
        rfidInfo.set(e.info);
        applyAutoLabelProps(e.info);
      });

      newClient.on("heartbeatfailed", (e) => {
        heartbeatFails.set(e.failedAttempts);
        console.warn(`Heartbeat failed ${e.failedAttempts}/${newClient.getHeartbeatMaxFails()}`);
      });
    }

    return newClient;
  });
};
