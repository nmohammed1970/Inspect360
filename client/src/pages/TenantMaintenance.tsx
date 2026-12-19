import { MessageSquare } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

export default function TenantMaintenance() {
  return (
    <div className={cn(pagePad, "min-w-0")}>
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5" />
            Report maintenance with IVY
          </CardTitle>
          <CardDescription>
            Open IVY from the button in the corner. Describe the issue, review the suggested fixes,
            then reply yes if you want it logged as a maintenance request. Your property and block
            are taken from your tenancy automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row gap-2">
          <Button asChild>
            <Link href="/tenant/home">Go to Home and open IVY</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/tenant/log-request">Log a request manually</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
