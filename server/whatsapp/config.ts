export function getWhatsAppGraphApiVersion(): string {
  return (process.env.META_GRAPH_API_VERSION || "v21.0").trim() || "v21.0";
}

export function getWhatsAppPlatformConfig() {
  const appId = (process.env.META_APP_ID || "").trim();
  const appSecret = (process.env.META_APP_SECRET || "").trim();
  const configId = (process.env.META_WHATSAPP_CONFIG_ID || "").trim();
  const graphApiVersion = getWhatsAppGraphApiVersion();
  return { appId, appSecret, configId, graphApiVersion };
}

export function isWhatsAppConnectConfigured(): boolean {
  const { appId, appSecret, configId } = getWhatsAppPlatformConfig();
  return Boolean(appId && appSecret && configId);
}

/** Public fields safe to return to the browser (no secrets). */
export function getWhatsAppPublicSdkConfig() {
  if (!isWhatsAppConnectConfigured()) {
    return {
      configured: false as const,
      appId: null,
      configId: null,
      graphApiVersion: getWhatsAppGraphApiVersion(),
    };
  }
  const { appId, configId, graphApiVersion } = getWhatsAppPlatformConfig();
  return {
    configured: true as const,
    appId,
    configId,
    graphApiVersion,
  };
}
