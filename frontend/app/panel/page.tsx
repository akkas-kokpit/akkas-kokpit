import { AppShell } from "@/components/layout/app-shell";
import { ComingSoon } from "@/components/layout/coming-soon";

export default function PanelPage() {
  return (
    <AppShell allowedRoles={["USER"]}>
      <ComingSoon title="Günlük kayıtlarım" />
    </AppShell>
  );
}