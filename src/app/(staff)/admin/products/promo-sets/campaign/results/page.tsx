import { StaffHeading } from "@/components/staff/staff-heading";
import { requireStaffSession } from "@/lib/server/staff-session";
import { catalogStaff } from "@/lib/server/catalog/access";
import { catalogStaffCopy } from "@/i18n/catalog-staff-uk";
import { CampaignReport } from "@/components/staff/reports/campaign";
export const metadata = { title: "Результати кампанії | Caviar Berry" };
export default async function ResultsPage() {
  await requireStaffSession();
  if (!(await catalogStaff()))
    return <p role="alert">{catalogStaffCopy.errors.denied}</p>;
  return (
    <>
      <StaffHeading
        title="Результати кампанії"
        back={{ href: "/admin/products/promo-sets", label: "Акційні набори" }}
      />
      <CampaignReport />
    </>
  );
}
