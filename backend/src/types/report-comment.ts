/** Rapora yazılan bir cevap */
export interface ReportCommentItem {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; fullName: string };
  /** Cevabı ekrana bakan kişi mi yazdı? (sağa/sola hizalamak için) */
  isMine: boolean;
  /** Ortak mesaj mı? false: eski özel mesaj (yalnızca taraflar ve Admin görür) */
  isShared: boolean;
  /** Mesajı göremeyen kişiler ("Kime" satırından çıkarılanlar) */
  hiddenFromIds: number[];
  /** Cevabın yazıldığı kişi. Cevabı yalnızca yazan ve bu kişi görür. */
  toUser: { id: number; fullName: string } | null;
}

/** Kişinin henüz görmediği cevaplar */
export interface UnreadRepliesResponse {
  /** Hepsinin toplamı */
  total: number;
  /** Kendi raporlarına gelen cevaplar ("Günlük raporum" rozeti) */
  mine: number;
  /** Sana gönderilen raporlardaki cevaplar ("Gelen raporlar" rozeti) */
  received: number;
  /** Rapor listelerinde hangi raporda yeni cevap olduğunu göstermek için */
  reports: { reportId: number; count: number; isMine: boolean }[];
}