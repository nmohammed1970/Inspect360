import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Pen,
  PoundSterling,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/StatusBadge";
import { ContextualLink } from "@/navigation";
import { cn } from "@/lib/utils";
import { tabsListScroll, textBreak } from "@/lib/responsive";
import type { SemanticTone } from "@shared/statusPriorityStyles";

export type TenantAlertItem = {
  id: string;
  title: string;
  meta?: string;
  href: string;
  badge?: string;
  badgeTone?: SemanticTone;
};

type TenantHomeAlertsProps = {
  inspections: TenantAlertItem[];
  requests: TenantAlertItem[];
  rent: TenantAlertItem[];
  signatures: TenantAlertItem[];
  tenancy: TenantAlertItem[];
  showRequests: boolean;
  showRent: boolean;
  totalAlerts: number;
};

const SCROLL_CAP =
  "max-h-[calc((4.75rem*5)+(0.5rem*4))] overflow-y-auto overscroll-contain space-y-2 pr-1";

function EmptyTab({ message }: { message: string }) {
  return (
    <div className="text-center py-8 text-muted-foreground">
      <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
      <p>{message}</p>
    </div>
  );
}

function AlertRows({
  items,
  icon: Icon,
  iconClass,
  wrapClass,
  testIdPrefix,
}: {
  items: TenantAlertItem[];
  icon: typeof ClipboardCheck;
  iconClass: string;
  wrapClass: string;
  testIdPrefix: string;
}) {
  return (
    <div className={SCROLL_CAP} data-testid={`alerts-${testIdPrefix}-scroll`}>
      {items.map((item) => (
        <ContextualLink key={item.id} href={item.href} fromLabel="Home">
          <div
            className="flex items-center justify-between gap-3 p-3 rounded-lg border hover-elevate cursor-pointer min-h-[4.75rem] min-w-0"
            data-testid={`alert-${testIdPrefix}-${item.id}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center shrink-0",
                  wrapClass,
                )}
              >
                <Icon className={cn("h-4 w-4", iconClass)} />
              </div>
              <div className={cn("min-w-0", textBreak)}>
                <p className="font-medium text-sm">{item.title}</p>
                {item.meta ? (
                  <p className="text-xs text-muted-foreground">{item.meta}</p>
                ) : null}
              </div>
            </div>
            {item.badge ? (
              <StatusBadge
                tone={item.badgeTone || "action"}
                appearance="soft"
                className="shrink-0 text-xs capitalize"
              >
                {item.badge}
              </StatusBadge>
            ) : null}
          </div>
        </ContextualLink>
      ))}
    </div>
  );
}

function defaultTab(props: TenantHomeAlertsProps): string {
  if (props.inspections.length) return "inspections";
  if (props.showRequests && props.requests.length) return "requests";
  if (props.showRent && props.rent.length) return "rent";
  if (props.signatures.length) return "signatures";
  if (props.tenancy.length) return "tenancy";
  return "inspections";
}

export function TenantHomeAlerts(props: TenantHomeAlertsProps) {
  const {
    inspections,
    requests,
    rent,
    signatures,
    tenancy,
    showRequests,
    showRent,
    totalAlerts,
  } = props;

  return (
    <Card data-testid="panel-tenant-alerts">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <AlertCircle
              className={cn(
                "h-5 w-5",
                totalAlerts > 0 ? "text-destructive" : "text-muted-foreground",
              )}
            />
            Action Required
          </CardTitle>
          <Badge
            variant={totalAlerts > 0 ? "destructive" : "secondary"}
            className="text-xs"
            data-testid="badge-tenant-alerts-total"
          >
            {totalAlerts} {totalAlerts === 1 ? "item" : "items"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue={defaultTab(props)} className="w-full min-w-0">
          <TabsList className={tabsListScroll}>
            <TabsTrigger
              value="inspections"
              className="text-xs md:text-sm shrink-0"
              data-testid="tab-tenant-inspections"
            >
              Inspections ({inspections.length})
            </TabsTrigger>
            {showRequests ? (
              <TabsTrigger
                value="requests"
                className="text-xs md:text-sm shrink-0"
                data-testid="tab-tenant-requests"
              >
                Requests ({requests.length})
              </TabsTrigger>
            ) : null}
            {showRent ? (
              <TabsTrigger
                value="rent"
                className="text-xs md:text-sm shrink-0"
                data-testid="tab-tenant-rent"
              >
                Rent ({rent.length})
              </TabsTrigger>
            ) : null}
            <TabsTrigger
              value="signatures"
              className="text-xs md:text-sm shrink-0"
              data-testid="tab-tenant-signatures"
            >
              Signatures ({signatures.length})
            </TabsTrigger>
            <TabsTrigger
              value="tenancy"
              className="text-xs md:text-sm shrink-0"
              data-testid="tab-tenant-tenancy"
            >
              Tenancy ({tenancy.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="inspections" className="mt-4">
            {inspections.length === 0 ? (
              <EmptyTab message="You’re all clear — no inspections need action" />
            ) : (
              <AlertRows
                items={inspections}
                icon={ClipboardCheck}
                wrapClass="bg-primary/10"
                iconClass="text-primary"
                testIdPrefix="inspections"
              />
            )}
          </TabsContent>

          {showRequests ? (
            <TabsContent value="requests" className="mt-4">
              {requests.length === 0 ? (
                <EmptyTab message="You’re all clear — no open requests" />
              ) : (
                <AlertRows
                  items={requests}
                  icon={Wrench}
                  wrapClass="bg-[color:var(--brand-warning)]/15"
                  iconClass="text-[color:var(--brand-warning)]"
                  testIdPrefix="requests"
                />
              )}
            </TabsContent>
          ) : null}

          {showRent ? (
            <TabsContent value="rent" className="mt-4">
              {rent.length === 0 ? (
                <EmptyTab message="You’re all clear — no rent actions" />
              ) : (
                <AlertRows
                  items={rent}
                  icon={PoundSterling}
                  wrapClass="bg-[color:var(--brand-critical)]/10"
                  iconClass="text-[color:var(--brand-critical)]"
                  testIdPrefix="rent"
                />
              )}
            </TabsContent>
          ) : null}

          <TabsContent value="signatures" className="mt-4">
            {signatures.length === 0 ? (
              <EmptyTab message="You’re all clear — nothing waiting for your signature" />
            ) : (
              <AlertRows
                items={signatures}
                icon={Pen}
                wrapClass="bg-orange-100 dark:bg-orange-900/20"
                iconClass="text-orange-600 dark:text-orange-400"
                testIdPrefix="signatures"
              />
            )}
          </TabsContent>

          <TabsContent value="tenancy" className="mt-4">
            {tenancy.length === 0 ? (
              <EmptyTab message="You’re all clear — no tenancy deadlines soon" />
            ) : (
              <AlertRows
                items={tenancy}
                icon={Calendar}
                wrapClass="bg-[color:var(--brand-info)]/10"
                iconClass="text-[color:var(--brand-info)]"
                testIdPrefix="tenancy"
              />
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
