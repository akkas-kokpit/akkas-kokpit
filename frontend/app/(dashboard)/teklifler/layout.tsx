/**
 * Teklif sayfaları bilgisayarda %80 ölçekle gösterilir (tarayıcıyı %80'e almakla
 * aynı görünüm). Menü ve diğer sayfalar etkilenmez; telefon ve tablette normal boyuttadır.
 */
export default function OffersLayout({ children }: { children: React.ReactNode }) {
      return <div className="lg:[zoom:0.65]">{children}</div>;
}