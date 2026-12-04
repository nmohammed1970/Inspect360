import { useEffect } from "react";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import {
  COMPANY_MODULE_META,
  type CompanyModuleKey,
} from "@shared/companyModules";
import { Loader2 } from "lucide-react";

type CompanyModuleRouteProps = {
  module: CompanyModuleKey;
  children: React.ReactNode;
  /** Where to send the user when the module is OFF. Defaults to /dashboard. */
  fallbackHref?: string;
};

const MODULE_FALLBACK_HREF: Partial<Record<CompanyModuleKey, string>> = {
  // Legacy Blocks list replaces the BM workspace when the module is off.
  block_management: "/blocks",
};

/**
 * Redirects away with a toast when the org company module is OFF.
 * Fail closed while org flags are loading.
 */
export function CompanyModuleRoute({
  module,
  children,
  fallbackHref,
}: CompanyModuleRouteProps) {
  const { isCompanyModuleEnabled, isLoading, isReady } = useCompanyModules();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const enabled = isReady && isCompanyModuleEnabled(module);
  const redirectTo = fallbackHref ?? MODULE_FALLBACK_HREF[module] ?? "/dashboard";

  useEffect(() => {
    if (isLoading || !isReady) return;
    if (!enabled) {
      const label = COMPANY_MODULE_META[module].label;
      toast({
        title: "Module disabled",
        description: `${label} is turned off for your organization. Enable it in Settings → Internal Modules.`,
        variant: "destructive",
      });
      setLocation(redirectTo);
    }
  }, [enabled, isLoading, isReady, module, redirectTo, setLocation, toast]);

  if (isLoading || !isReady) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!enabled) return null;

  return <>{children}</>;
}
