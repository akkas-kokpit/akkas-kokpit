/** Rapora yazılan bir cevap */
export interface ReportCommentItem {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; fullName: string };
  /** Cevabı ekrana bakan kişi mi yazdı? (sağa/sola hizalamak için) */
  isMine: boolean;
}

/** Kişinin henüz görmediği cevaplar */
export interface UnreadRepliesResponse {
  /** Menüdeki rozet için toplam */
  total: number;
  /** Rapor listelerinde hangi raporda yeni cevap olduğunu göstermek için */
  reports: { reportId: number; count: number }[];
}