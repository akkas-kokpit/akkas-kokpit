import type { ReactNode } from "react";

import { AppHeader } from "./app-header";
import { AppSidebar } from "./app-sidebar";
import { TrainingProvider } from "./training/training-context";

export function DashboardShell({ children }: { children: ReactNode }) {
  return (
    // Eğitimler bir kez yüklenir: üst çubuktaki "Nasıl kullanılır?" ve Eğitimler sayfası kullanır
    <TrainingProvider>
      <div className="flex min-h-dvh md:h-dvh md:overflow-hidden">
        <AppSidebar />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="sticky top-0 z-30 md:static md:z-auto">
            <AppHeader />
          </div>

          <main className="relative flex-1 px-4 py-4 sm:px-8 sm:py-8 md:min-h-0 md:overflow-y-auto">
            <div className="mx-auto w-full max-w-[1920px]">{children}</div>
          </main>
        </div>
      </div>
    </TrainingProvider>
  );
}
