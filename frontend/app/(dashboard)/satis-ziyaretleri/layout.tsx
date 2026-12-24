/** Ziyaret ekranları: biraz küçük görünüm (büyük ekranda) */
export default function VisitsLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.8]">{children}</div>;
}