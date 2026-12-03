import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Printer, ArrowLeft, QrCode } from "lucide-react";
import type { AssetInventory } from "@shared/schema";

function qrImageUrl(payload: string, size = 280) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(payload)}`;
}

export default function AssetQrPrintPage() {
  const [, params] = useRoute("/asset-inventory/:id/qr-print");
  const assetId = params?.id;

  const { data: asset, isLoading, error } = useQuery<AssetInventory>({
    queryKey: ["/api/asset-inventory", assetId],
    enabled: Boolean(assetId),
  });

  const scanUrl = useMemo(() => {
    if (!asset?.qrToken || typeof window === "undefined") return "";
    const origin = window.location.origin;
    return `${origin}/asset-inventory?qr=${encodeURIComponent(asset.qrToken)}`;
  }, [asset?.qrToken]);

  if (isLoading) {
    return <div className="p-6 text-muted-foreground">Loading QR label…</div>;
  }

  if (error || !asset) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-destructive">Asset not found or QR unavailable.</p>
        <Button asChild variant="outline">
          <Link href="/asset-inventory">Back</Link>
        </Button>
      </div>
    );
  }

  if (!asset.qrToken) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-muted-foreground">
          No QR token on this asset yet. Issue a QR from the asset editor first.
        </p>
        <Button asChild>
          <Link href={`/asset-inventory/${asset.id}/edit`}>Open asset</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl p-6 print:p-0">
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Button asChild variant="outline" size="sm">
          <Link href={`/asset-inventory/${asset.id}/edit`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to asset
          </Link>
        </Button>
        <Button size="sm" onClick={() => window.print()} data-testid="button-print-asset-qr">
          <Printer className="mr-2 h-4 w-4" />
          Print label
        </Button>
      </div>

      <div
        className="rounded-lg border bg-white p-8 text-center text-black shadow-sm print:border-0 print:shadow-none"
        data-testid="asset-qr-print-label"
      >
        <div className="mb-2 flex items-center justify-center gap-2 text-sm uppercase tracking-wide text-neutral-600">
          <QrCode className="h-4 w-4" />
          Inspect360 asset
        </div>
        <h1 className="text-2xl font-semibold leading-tight">{asset.name}</h1>
        {asset.assetRef ? (
          <p className="mt-1 font-mono text-sm text-neutral-700">{asset.assetRef}</p>
        ) : null}
        {asset.location || asset.category ? (
          <p className="mt-2 text-sm text-neutral-600">
            {[asset.category, asset.location].filter(Boolean).join(" · ")}
          </p>
        ) : null}
        <div className="mx-auto mt-6 flex justify-center">
          <img
            src={qrImageUrl(scanUrl)}
            alt={`QR for ${asset.name}`}
            width={280}
            height={280}
            className="h-[280px] w-[280px]"
          />
        </div>
        <p className="mt-4 break-all font-mono text-[10px] text-neutral-500">{scanUrl}</p>
        <p className="mt-2 text-xs text-neutral-500">
          Staff scan only — no personal data embedded. Rotating the QR revokes this label.
        </p>
      </div>
    </div>
  );
}
