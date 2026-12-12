import { ui } from "@/components/ui/styles";
import { StorefrontLink } from "./storefront-link";

export function StorefrontBackLink({
  section,
  children,
}: {
  section: string;
  children: string;
}) {
  return (
    <StorefrontLink
      className={`b-link ${ui.bLink} storefront-back`}
      section={section}
    >
      <svg className="arr" viewBox="0 0 22 9" aria-hidden="true">
        <path
          d="M22 4.5H1M5 .8 1 4.5l4 3.7"
          fill="none"
          stroke="currentColor"
        />
      </svg>
      {children}
    </StorefrontLink>
  );
}
