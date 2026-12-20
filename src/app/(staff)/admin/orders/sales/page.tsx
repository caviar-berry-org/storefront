import { StaffHeading } from "@/components/staff/staff-heading";
import { requireStaffSession } from "@/lib/server/staff-session";
import { AdminSectionTabs } from "@/components/staff/admin-section-tabs";
import { getAdminSection } from "@/components/staff/navigation";
import { SalesReport } from "@/components/staff/reports/sales";
export const metadata = { title: "Продажі | Caviar Berry" };
export default async function SalesPage() {
  await requireStaffSession();
  return (
    <>
      <StaffHeading title="Замовлення" />
      <AdminSectionTabs
        section={getAdminSection(["orders"])!.section}
        selected="sales"
      />
      <SalesReport />
    </>
  );
}
