import { AppShell } from "@/components/layout/app-shell";
import { ComingSoon } from "@/components/layout/coming-soon";

export default function AdminPage() {
  return (
    <AppShell allowedRoles={["ADMIN"]}>
      <ComingSoon title="Günlük görünüm" />
    </AppShell>
  );
}
