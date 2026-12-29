import type Stripe from "stripe";
import type { BillingCycle } from "@shared/managedUnitPricing";

const intervalOf = (cycle: BillingCycle | null) =>
  cycle === null ? null : cycle === "yearly" ? ("year" as const) : ("month" as const);

function matches(price: Stripe.Price, amountMinor: number, cycle: BillingCycle | null): boolean {
  return (
    price.active &&
    price.currency === "gbp" &&
    price.unit_amount === amountMinor &&
    (price.recurring?.interval ?? null) === intervalOf(cycle) &&
    (price.recurring?.interval_count ?? 1) === 1 &&
    price.tax_behavior !== "inclusive"
  );
}

/**
 * The Stripe price that charges exactly what the catalogue shows. Stripe prices cannot be edited, so
 * a changed amount gets a new price that takes over the lookup key. Subscriptions already on the old
 * price stay on it. `cycle: null` is a one-off purchase.
 */
export async function ensureCataloguePrice(
  stripe: Stripe,
  input: {
    lookupKey: string;
    amountMinor: number;
    cycle: BillingCycle | null;
    productName: string;
    metadata: Record<string, string>;
  },
): Promise<Stripe.Price> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error(`Catalogue price ${input.lookupKey} has no valid amount`);
  }
  const found = await stripe.prices.list({
    lookup_keys: [input.lookupKey],
    limit: 1,
    expand: ["data.product"],
  });
  const existing = found.data[0];
  if (existing && matches(existing, input.amountMinor, input.cycle)) return existing;

  const product = existing?.product;
  const reusable = product && typeof product === "object" && !product.deleted && product.active ? product.id : null;
  const interval = intervalOf(input.cycle);
  return stripe.prices.create(
    {
      ...(reusable ? { product: reusable } : { product_data: { name: input.productName } }),
      currency: "gbp",
      unit_amount: input.amountMinor,
      ...(interval ? { recurring: { interval } } : {}),
      tax_behavior: "exclusive",
      lookup_key: input.lookupKey,
      transfer_lookup_key: true,
      metadata: input.metadata,
    },
    // Two purchases at once must not create two prices.
    {
      idempotencyKey: [
        "catalogue-price",
        input.lookupKey,
        input.amountMinor,
        existing?.id ?? "first",
        input.metadata.priceVersionId ?? "",
      ].join("-"),
    },
  );
}
