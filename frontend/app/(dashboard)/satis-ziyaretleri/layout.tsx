/** Ziyaret ekranları: %75 görünüm (büyük ekranda) */
export default function VisitsLayout({ children }: { children: React.ReactNode }) {
  return <div className="lg:[zoom:0.75]">{children}</div>;
}