import { managesCatalog } from "@/domain/staff-team";
import { Suspense } from "react";
import { DashboardAnalytics } from "@/components/staff/dashboard-analytics";
import { DashboardMetrics } from "@/components/staff/dashboard-metrics";
import { OrdersTrendPanel } from "@/components/staff/orders-trend";
import { StaffHeading } from "@/components/staff/staff-heading";
import { StaffBusy } from "@/components/staff/staff-feedback";
import { AdminDashboard } from "@/components/staff/admin-dashboard";
import { staffCopy } from "@/i18n/staff-uk";
import { requireStaffSession } from "@/lib/server/staff-session";

import { loadDashboardPayments } from "./analytics-actions";

import { GeoReport } from "@/components/staff/geo-report";
import { loadGeoReport } from "./geo-action";
import { loadTraffic } from "./traffic-action";

export const metadata = {
  title: `${staffCopy.sections.overview} | ${staffCopy.brand}`,
};

export default async function AdminPage() {
  const staff = await requireStaffSession();
  return (
    <AdminDashboard
      metrics={
        <Suspense
          fallback={
            <>
              <StaffHeading title={staffCopy.sections.overview} />
              <StaffBusy />
            </>
          }
        >
          <DashboardMetrics />
        </Suspense>
      }
      // The panel counts nothing until a staff member asks, and keeps every
      // window it has already fetched, so switching back costs no request.
      trend={<OrdersTrendPanel />}
      geography={<GeoReport loadAction={loadGeoReport} />}
      analytics={
        <DashboardAnalytics
          canOpenInventory={managesCatalog(staff.role)}
          loadAction={loadDashboardPayments}
          trafficAction={loadTraffic}
        />
      }
    />
  );
}
