import type { SVGProps } from "react";

export function SlidersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="24" height="24" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M3 7H6"/>
      <path d="M12 7H21"/>
      <path d="M3 17H12"/>
      <path d="M18 17H21"/>
      <circle cx="9" cy="7" r="3"/>
      <circle cx="15" cy="17" r="3"/>
    </svg>
  );
}
