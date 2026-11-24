import { LeaveRequestsScreen } from "@/app/(dashboard)/_components/screens/leave-requests-screen";

/** Tüm İzinler: yalnızca İK (leaves:approve); şirketteki herkesin izinleri */
export default function AllLeavesPage() {
  return <LeaveRequestsScreen scope="all" />;
}
