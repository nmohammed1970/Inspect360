import { useQuery } from "@tanstack/react-query";
import { Coins } from "lucide-react";
import { creditName, formatCount, formatDate, type CreditKind } from "@/lib/billing";
import { SectionHeading } from "./SectionHeading";

type Grant = { id: string; kind: CreditKind; remaining: number; source: string; expiresAt: string | null };
export type UpcomingGrant = { kind: CreditKind; quantity: number; at: string };

const sourceName = (source: string) =>
  source === "topup" || source === "addon_pack" ? "Bought" : source === "plan_inclusion" ? "Included with your plan" : "Added by Inspect360";

/** What can be used now, when it runs out, and what is still to come. Kept apart on purpose. */
export function CreditBalances({ upcoming }: { upcoming: UpcomingGrant[] }) {
  const { data } = useQuery<{ balances: Record<CreditKind, number>; grants: Grant[] }>({ queryKey: ["/api/billing/v2/credits"] });
  if (!data) return null;
  return (
    <section className="billing-glass-card p-5 md:p-6" data-testid="credit-balances">
      <div className="space-y-4">
        <SectionHeading icon={Coins} title="Your credits">The credits that run out first are used first.</SectionHeading>
        <div className="grid gap-4 md:grid-cols-2">
          {(["inspection", "sms"] as const).map((kind) => {
            const grants = data.grants.filter((g) => g.kind === kind);
            const next = upcoming.filter((g) => g.kind === kind);
            return (
              <div key={kind} className="billing-metric space-y-3 text-sm">
                <h3 className="font-medium">{creditName(kind)} credits</h3>
                <p className="text-2xl font-bold tabular-nums" data-testid={`balance-${kind}`}>
                  {formatCount(data.balances[kind])} <span className="text-sm font-normal text-muted-foreground">ready to use</span>
                </p>
                {grants.length ? (
                  <ul className="space-y-1">
                    {grants.map((g) => (
                      <li key={g.id} className="flex flex-wrap justify-between gap-x-3">
                        <span>{formatCount(g.remaining)} · {sourceName(g.source)}</span>
                        <span className="text-muted-foreground">{g.expiresAt ? `Until ${formatDate(g.expiresAt)}` : "No end date"}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {next.map((g) => (
                  <p key={g.at} className="border-t pt-2 text-muted-foreground" data-testid={`upcoming-${kind}`}>
                    Next: {formatCount(g.quantity)} on {formatDate(g.at)}, once your subscription is paid
                  </p>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
