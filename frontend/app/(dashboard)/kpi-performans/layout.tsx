/**
 * KPI / Performans sayfası bilgisayarda %75 ölçekle gösterilir: tarayıcıyı %75'e
 * almakla aynı görünüm, menü ve diğer sayfalar etkilenmez. Telefon ve tablette
 * yazılar okunmaz olmasın diye normal boyutta kalır.
 */
export default function KpiLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.75]">{children}</div>;
}
