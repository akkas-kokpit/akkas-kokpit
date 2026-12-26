import { redirect } from "next/navigation";

/** Eski sayfa: hareketler artık Tüm Personel Takibi tablosunun son sütununda */
export default function Page() {
  redirect("/csys/personel-takibi");
}
