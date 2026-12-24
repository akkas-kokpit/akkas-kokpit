import { redirect } from "next/navigation";

/** Eski adres: günlük ve haftalık rapor artık tek ekranda */
export default function DailyReportPage() {
  redirect("/car-reports");
}
