/**
 * Performansım sayfası bilgisayarda %75 ölçekle gösterilir (KPI / Performans gibi):
 * menü ve diğer sayfalar etkilenmez; telefon ve tablette normal boyutta kalır.
 */
export default function MyPerformanceLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.75]">{children}</div>;
}
