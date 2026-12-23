import type { SVGProps } from "react";

export function ChevronLastIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="24" height="24" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M17 6V18"/>
      <path d="M7 6L13 12L7 18"/>
    </svg>
  );
}
