import Image from "next/image";
import { cn } from "@/lib/utils";

/** AKKAŞ / KOKPİT logosu. Genişliği className ile ver: "w-32", "w-64" gibi */
export function KokpitLogo({
  className,
  variant = "koyu",
}: {
  className?: string;
  variant?: "koyu" | "beyaz";
}) {
  return (
    <Image
      src={
        variant === "beyaz"
          ? "/brand/akkas-kokpit-logo-beyaz.png"
          : "/brand/akkas-kokpit-logo.png"
      }
      alt="Akkaş Kokpit"
      width={542}
      height={269}
      priority
      className={cn("h-auto w-40", className)}
    />
  );
}
