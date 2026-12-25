/** Müşteri Ziyaret Raporum: %75 görünüm (büyük ekranda) */
export default function MySalesVisitsLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.75]">{children}</div>;
}