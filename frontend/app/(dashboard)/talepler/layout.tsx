/**
 * Yazılım Talepleri (liste ve talep ayrıntısı) bilgisayarda %75 ölçekle
 * gösterilir: Teklifler ve Hukuk Takip ile aynı görünüm, menü etkilenmez.
 * Telefon ve tablette yazılar okunmaz olmasın diye normal boyutta kalır.
 */
export default function RequestsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="lg:[zoom:0.75]">{children}</div>;
}
