import { VehicleRecordsScreen } from "../../_components/screens/vehicle-records-screen";
export default async function Page({params}:{params:Promise<{id:string}>}) {const {id}=await params;return <VehicleRecordsScreen vehicleId={Number(id)}/>;}
