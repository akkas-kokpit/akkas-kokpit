/**
 * Yazılım Talepleri (liste ve talep ayrıntısı) bilgisayarda küçük ölçüyle
 * gösterilir: Araç Yönetimi ve Resepsiyon ile aynı (globals.css, compact-scale).
 * Boşluklar küçülür, yazılar 11 pikselin altına inmez. Telefon etkilenmez.
 */
export default function RequestsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="compact-scale">{children}</div>;
}
