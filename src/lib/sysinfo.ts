// Browser-side app info for the footer: the build version (injected from
// mygo.config.ts by Vite) plus what the browser is willing to report about
// itself. There is no Go backend anymore, so OS/arch granularity is whatever
// the browser exposes.

export interface SysInfo {
  appVer: string;
  platform: string;
  language: string;
}

declare const __APP_VERSION__: string;

/** Collect the footer info line. Never throws on unusual browsers: missing
 * platform fields degrade to empty strings. */
export async function sysInfo(): Promise<SysInfo> {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return {
    appVer: __APP_VERSION__,
    platform: nav.userAgentData?.platform ?? nav.platform ?? "",
    language: navigator.language,
  };
}
