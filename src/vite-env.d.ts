/// <reference types="svelte" />
/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
declare const __APP_RELEASE_TAG__: string;
declare const __APP_COMMIT__: string;
declare const __BUILD_DATE__: string;

interface ImportMetaEnv {
  /** "true" stores saved labels on the server (server/) instead of the browser */
  readonly VITE_LABEL_SERVER?: string;
  /** Default timezone for new date/time objects, e.g. "Europe/Berlin" (build-time) */
  readonly VITE_DEFAULT_TIMEZONE?: string;
}

// not declared in ts lib, experimental feature
declare type FontData = {
  readonly family: string;
  readonly fullName: string;
  readonly postscriptName: string;
  readonly style: string;
};

declare function queryLocalFonts(): Promise<ReadonlyArray<FontData>>;

