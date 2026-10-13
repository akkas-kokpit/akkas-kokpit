import { AppShell } from "@/components/layout/app-shell";
import { ComingSoon } from "@/components/layout/coming-soon";

export default function VehiclesPage() {
  return (
    <AppShell allowedRoles={["ADMIN", "VEHICLE_MANAGER"]}>
      <ComingSoon title="Araçlar ve atamalar" />
    </AppShell>
  );
}
