import { DATE_TIME } from "@/lib/dates";
import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";

type WhatsAppConnectionItem = {
  id: string;
  status: string;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  lastError: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
};

type WhatsAppConnectionsResponse = {
  configured: boolean;
  appId: string | null;
  configId: string | null;
  graphApiVersion: string;
  connections: WhatsAppConnectionItem[];
};

type FbLoginResponse = {
  authResponse?: {
    code?: string;
    accessToken?: string;
  };
  status?: string;
};

declare global {
  interface Window {
    fbAsyncInit?: () => void;
    FB?: {
      init: (opts: Record<string, unknown>) => void;
      login: (
        callback: (response: FbLoginResponse) => void,
        options: Record<string, unknown>,
      ) => void;
    };
  }
}

function loadFacebookSdk(appId: string, graphApiVersion: string): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Facebook SDK requires a browser"));
  }
  if (window.FB) {
    window.FB.init({
      appId,
      cookie: true,
      xfbml: false,
      version: graphApiVersion,
    });
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.getElementById("facebook-jssdk");
    if (existing) {
      const check = window.setInterval(() => {
        if (window.FB) {
          window.clearInterval(check);
          window.FB.init({
            appId,
            cookie: true,
            xfbml: false,
            version: graphApiVersion,
          });
          resolve();
        }
      }, 50);
      window.setTimeout(() => {
        window.clearInterval(check);
        reject(new Error("Timed out loading Facebook SDK"));
      }, 15000);
      return;
    }

    window.fbAsyncInit = () => {
      window.FB?.init({
        appId,
        cookie: true,
        xfbml: false,
        version: graphApiVersion,
      });
      resolve();
    };

    const script = document.createElement("script");
    script.id = "facebook-jssdk";
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.onerror = () => reject(new Error("Failed to load Facebook SDK"));
    document.body.appendChild(script);
  });
}

function parseEmbeddedSignupSession(raw: unknown): {
  code?: string;
  wabaId?: string;
  phoneNumberId?: string;
} {
  if (!raw) return {};
  let data: any = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return {};
    }
  }

  const code =
    data?.code ||
    data?.authResponse?.code ||
    data?.data?.code ||
    undefined;
  const wabaId =
    data?.waba_id ||
    data?.wabaId ||
    data?.data?.waba_id ||
    data?.data?.wabaId ||
    undefined;
  const phoneNumberId =
    data?.phone_number_id ||
    data?.phoneNumberId ||
    data?.data?.phone_number_id ||
    data?.data?.phoneNumberId ||
    undefined;

  return { code, wabaId, phoneNumberId };
}

export default function WhatsAppIntegrationSettings() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isOwner = user?.role === "owner";
  const [connectingUi, setConnectingUi] = useState(false);
  const [busyConnectionId, setBusyConnectionId] = useState<string | null>(null);
  const sessionPayloadRef = useRef<unknown>(null);

  const { data, isLoading } = useQuery<WhatsAppConnectionsResponse>({
    queryKey: ["/api/whatsapp/connections"],
  });

  const connections = data?.connections ?? [];
  const connectedCount = connections.filter((c) => c.status === "connected").length;

  const connectMutation = useMutation({
    mutationFn: async (payload: {
      code: string;
      wabaId: string;
      phoneNumberId: string;
    }) => {
      const res = await apiRequest("POST", "/api/whatsapp/connect", payload);
      return res.json() as Promise<WhatsAppConnectionItem>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/whatsapp/connections"] });
      toast({
        title: "WhatsApp connected",
        description: "Your WhatsApp Business number is linked to Inspect360.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Could not connect WhatsApp",
        description: error.message,
      });
    },
    onSettled: () => setConnectingUi(false),
  });

  const disconnectMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      setBusyConnectionId(connectionId);
      const res = await apiRequest(
        "POST",
        `/api/whatsapp/connections/${connectionId}/disconnect`,
      );
      return res.json() as Promise<WhatsAppConnectionItem>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/whatsapp/connections"] });
      toast({
        title: "WhatsApp disconnected",
        description: "Inspect360 will no longer use this WhatsApp number.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Disconnect failed",
        description: error.message,
      });
    },
    onSettled: () => setBusyConnectionId(null),
  });

  const refreshMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      setBusyConnectionId(connectionId);
      const res = await apiRequest(
        "POST",
        `/api/whatsapp/connections/${connectionId}/refresh-status`,
      );
      return res.json() as Promise<WhatsAppConnectionItem>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/whatsapp/connections"] });
      toast({ title: "Status refreshed" });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Refresh failed",
        description: error.message,
      });
    },
    onSettled: () => setBusyConnectionId(null),
  });

  const startEmbeddedSignup = useCallback(async () => {
    if (!data?.configured || !data.appId || !data.configId) {
      toast({
        variant: "destructive",
        title: "WhatsApp connect is not configured",
        description:
          "Ask your platform admin to set META_APP_ID, META_APP_SECRET, and META_WHATSAPP_CONFIG_ID.",
      });
      return;
    }

    setConnectingUi(true);
    sessionPayloadRef.current = null;

    const onMessage = (event: MessageEvent) => {
      if (typeof event.origin !== "string" || !event.origin.includes("facebook")) {
        return;
      }
      try {
        const payload =
          typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (
          payload?.type === "WA_EMBEDDED_SIGNUP" ||
          payload?.event === "FINISH" ||
          payload?.data?.waba_id ||
          payload?.data?.phone_number_id
        ) {
          sessionPayloadRef.current = payload;
        }
      } catch {
        /* ignore non-JSON */
      }
    };
    window.addEventListener("message", onMessage);

    try {
      await loadFacebookSdk(data.appId, data.graphApiVersion || "v21.0");
      if (!window.FB) {
        throw new Error("Facebook SDK unavailable");
      }

      await new Promise<void>((resolve, reject) => {
        window.FB!.login(
          (response) => {
            try {
              const fromSession = parseEmbeddedSignupSession(
                sessionPayloadRef.current,
              );
              const code =
                response?.authResponse?.code || fromSession.code || undefined;
              const wabaId = fromSession.wabaId;
              const phoneNumberId = fromSession.phoneNumberId;

              if (!code || !wabaId || !phoneNumberId) {
                reject(
                  new Error(
                    "Embedded Signup did not return code, WABA id, and phone number id. Complete the Meta flow and try again.",
                  ),
                );
                return;
              }

              connectMutation.mutate({ code, wabaId, phoneNumberId });
              resolve();
            } catch (err) {
              reject(
                err instanceof Error
                  ? err
                  : new Error("Failed to finish WhatsApp connect"),
              );
            }
          },
          {
            config_id: data.configId,
            response_type: "code",
            override_default_response_type: true,
            extras: {
              setup: {},
              featureType: "whatsapp_business_app_onboarding",
              sessionInfoVersion: "3",
            },
          },
        );
      });
    } catch (err) {
      setConnectingUi(false);
      toast({
        variant: "destructive",
        title: "Could not start WhatsApp connect",
        description: err instanceof Error ? err.message : "Try again",
      });
    } finally {
      window.removeEventListener("message", onMessage);
    }
  }, [connectMutation, data, toast]);

  const busy =
    connectingUi ||
    connectMutation.isPending ||
    disconnectMutation.isPending ||
    refreshMutation.isPending;

  return (
    <Card data-testid="card-whatsapp-integration">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5" />
              WhatsApp
            </CardTitle>
            <CardDescription>
              Connect one or more WhatsApp Business numbers to this organisation.
              Messaging features will use these connections once enabled.
            </CardDescription>
          </div>
          <Badge
            variant={connectedCount > 0 ? "default" : "outline"}
            data-testid="badge-whatsapp-status"
          >
            {connectedCount > 0
              ? `${connectedCount} connected`
              : "none connected"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">
            Loading WhatsApp connections…
          </p>
        ) : (
          <>
            {!data?.configured && (
              <p
                className="text-sm text-muted-foreground"
                data-testid="text-whatsapp-not-configured"
              >
                WhatsApp connect is not configured on this server. Set
                META_APP_ID, META_APP_SECRET, and META_WHATSAPP_CONFIG_ID.
              </p>
            )}

            {connections.length === 0 ? (
              <p
                className="text-sm text-muted-foreground"
                data-testid="text-whatsapp-empty"
              >
                No WhatsApp numbers linked yet.
              </p>
            ) : (
              <ul className="space-y-3" data-testid="list-whatsapp-connections">
                {connections.map((conn) => {
                  const rowBusy = busyConnectionId === conn.id;
                  return (
                    <li
                      key={conn.id}
                      className="rounded-md border p-3 space-y-2"
                      data-testid={`whatsapp-connection-${conn.id}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-medium truncate">
                            {conn.displayPhoneNumber ||
                              conn.phoneNumberId ||
                              "WhatsApp number"}
                          </p>
                          {conn.verifiedName && (
                            <p className="text-xs text-muted-foreground truncate">
                              {conn.verifiedName}
                            </p>
                          )}
                          {conn.connectedAt && conn.status === "connected" && (
                            <p className="text-xs text-muted-foreground">
                              Connected{" "}
                              {new Date(conn.connectedAt).toLocaleString("en-GB", DATE_TIME)}
                            </p>
                          )}
                        </div>
                        <Badge
                          variant={
                            conn.status === "connected" ? "default" : "outline"
                          }
                        >
                          {conn.status}
                        </Badge>
                      </div>
                      {conn.lastError && (
                        <p className="text-xs text-destructive">{conn.lastError}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => refreshMutation.mutate(conn.id)}
                          disabled={busy || rowBusy}
                          data-testid={`button-whatsapp-refresh-${conn.id}`}
                        >
                          Refresh
                        </Button>
                        {isOwner && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => disconnectMutation.mutate(conn.id)}
                            disabled={busy || rowBusy}
                            data-testid={`button-whatsapp-disconnect-${conn.id}`}
                          >
                            Disconnect
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {isOwner && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  onClick={() => void startEmbeddedSignup()}
                  disabled={busy || !data?.configured}
                  data-testid="button-whatsapp-connect"
                >
                  {connectingUi || connectMutation.isPending
                    ? "Connecting…"
                    : "Connect with WhatsApp"}
                </Button>
              </div>
            )}
            {!isOwner && (
              <p className="text-sm text-muted-foreground">
                Only owners can connect or disconnect WhatsApp.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
