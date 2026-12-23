import type { SVGProps } from "react";

export function Link2Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="24" height="24" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M9 7H8a5 5 0 0 0 0 10h1"/>
      <path d="M15 7h1a5 5 0 0 1 0 10h-1"/>
      <path d="M8 12H16"/>
    </svg>
  );
}
