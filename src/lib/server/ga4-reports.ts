import "server-only";
import { JWT } from "google-auth-library";
type Report = {
  rows?: {
    dimensionValues?: { value: string }[];
    metricValues: { value: string }[];
  }[];
  totals?: { metricValues: { value: string }[] }[];
  rowCount?: number;
  metadata?: {
    timeZone?: string;
    subjectToThresholding?: boolean;
    dataLossFromOtherRow?: boolean;
    samplingMetadatas?: unknown[];
  };
};

export function metric(value: string | undefined) {
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error("Invalid metric");
  return Number(value);
}

export const reportRequest = (
  first: string,
  last: string,
  dimensions: string[],
  metrics: string[],
) => ({
  dateRanges: [{ startDate: first, endDate: last }],
  dimensions: dimensions.map((name) => ({ name })),
  metrics: metrics.map((name) => ({ name })),
  limit: "1000",
});

export function reportConfig() {
  const property = process.env.GA4_REPORT_PROPERTY_ID;
  const email = process.env.GA4_REPORT_CLIENT_EMAIL;
  if (
    !property ||
    !/^\d+$/.test(property) ||
    !email ||
    !process.env.GA4_REPORT_PRIVATE_KEY
  )
    return null;
  return { property, email };
}
export async function runReports(
  property: string,
  email: string,
  requests: (ReturnType<typeof reportRequest> & {
    dimensionFilter?: object;
    orderBys?: object[];
    metricAggregations?: string[];
  })[],
) {
  const auth = new JWT({
    email,
    key: process.env.GA4_REPORT_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
  });
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error("Missing access token");
  const response = await fetch(
    "https://analyticsdata.googleapis.com/v1beta/properties/" +
      property +
      ":batchRunReports",
    {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ requests }),
    },
  );
  if (!response.ok)
    throw new Error(response.status === 403 ? "denied" : "unavailable");
  const { reports }: { reports: Report[] } = await response.json();
  if (
    reports.length !== requests.length ||
    reports.some(
      (r) =>
        !["Europe/Kyiv", "Europe/Kiev"].includes(r.metadata?.timeZone ?? ""),
    )
  )
    throw new Error("Invalid report window");
  return reports;
}
export function limited(report: Report) {
  return (
    (report.rowCount ?? 0) > (report.rows?.length ?? 0) ||
    !!report.metadata?.subjectToThresholding ||
    !!report.metadata?.dataLossFromOtherRow ||
    !!report.metadata?.samplingMetadatas?.length
  );
}
