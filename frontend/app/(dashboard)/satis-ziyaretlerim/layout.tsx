/** Müşteri Ziyaret Raporum: Teklifler gibi biraz küçük görünüm (büyük ekranda) */
export default function MySalesVisitsLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.65]">{children}</div>;
}