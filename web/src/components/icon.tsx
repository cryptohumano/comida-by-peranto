import type { ReactNode, SVGProps } from "react";

/** Iconos SVG en línea: no dependen de fuentes externas ni de red. */
const PATHS: Record<string, ReactNode> = {
  arrow_downward: <><path d="M12 4v15" /><path d="m6 13 6 6 6-6" /></>,
  arrow_upward: <><path d="M12 20V5" /><path d="m6 11 6-6 6 6" /></>,
  receipt_long: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6" /><path d="M9 12h6" /></>,
  savings: <><path d="M4 12a8 4 0 0 0 16 0" /><path d="M4 12v4a8 4 0 0 0 16 0v-4" /><path d="M16 10h4v4h-3" /><path d="M8 9h4" /></>,
  visibility: <><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
  visibility_off: <><path d="M3 3l18 18" /><path d="M10.6 6.2A10.8 10.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.7" /><path d="M6.3 8.2A17 17 0 0 0 2 12s3.6 6 10 6c1.5 0 2.8-.4 4-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  trending_up: <><path d="m4 17 5-5 4 3 7-8" /><path d="M15 7h5v5" /></>,
  trending_down: <><path d="m4 7 5 5 4-3 7 8" /><path d="M15 17h5v-5" /></>,
  account_balance_wallet: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 9h18" /><path d="M16 14h2" /></>,
  payments: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /><path d="M7 15h4" /></>,
  warning: <><path d="M12 4 2 20h20L12 4Z" /><path d="M12 10v4" /><path d="M12 17h.01" /></>,
  check_circle: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
  point_of_sale: <><rect x="4" y="4" width="16" height="11" rx="2" /><path d="M8 19h8" /><path d="M12 15v4" /><path d="M8 8h8" /></>,
  shopping_cart: <><path d="M3 4h2l2.2 10h10L19 7H6" /><circle cx="9" cy="18" r="1.5" /><circle cx="16" cy="18" r="1.5" /></>,
  move_to_inbox: <><path d="M4 13h4l2 3h4l2-3h4" /><path d="M5 5h14l2 8v6H3v-6l2-8Z" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .8-1.5 1.3-1.5 2.5" /><path d="M12 17h.01" /></>,
};

export function Icon({ name, className = "", ...rest }: { name: string; className?: string } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block shrink-0 ${className}`}
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name] ?? PATHS.help}
    </svg>
  );
}
