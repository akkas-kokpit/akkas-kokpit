import { KokpitLogo } from "@/components/brand/kokpit-logo";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return <KokpitLogo variant="beyaz" className={cn("w-20 sm:w-24", className)} />;
}