import { VehicleRecordsScreen } from "../_components/screens/vehicle-records-screen";

/** Periyodikler. Yaklaşanlar'daki plakadan `?arac=ID` ile o araç seçili açılır. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ arac?: string | string[] }>;
}) {
  const id = Number((await searchParams).arac);
  const initialVehicleId = Number.isInteger(id) && id > 0 ? id : undefined;
  return <VehicleRecordsScreen key={initialVehicleId ?? "ilk"} initialVehicleId={initialVehicleId} />;
}
