import React from "react";

interface BrandLogoProps {
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'h-8 w-auto' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 360 72"
    fill="none"
    className={className}
    role="img"
    aria-label="MONTRELIYA"
  >
    <circle cx="36" cy="36" r="24" stroke="#141414" strokeWidth="3.5" fill="none" />
    <line x1="36" y1="16" x2="36" y2="21" stroke="#141414" strokeWidth="3" strokeLinecap="square" />
    <line x1="36" y1="51" x2="36" y2="56" stroke="#141414" strokeWidth="3" strokeLinecap="square" />
    <line x1="16" y1="36" x2="21" y2="36" stroke="#141414" strokeWidth="3" strokeLinecap="square" />
    <line x1="51" y1="36" x2="56" y2="36" stroke="#141414" strokeWidth="3" strokeLinecap="square" />
    <line x1="36" y1="36" x2="24" y2="27" stroke="#B89B65" strokeWidth="3.6" strokeLinecap="round" />
    <line x1="36" y1="36" x2="49" y2="25" stroke="#B89B65" strokeWidth="3.6" strokeLinecap="round" />
    <circle cx="36" cy="36" r="3" fill="#B89B65" />
    <text
      x="76"
      y="48"
      fill="#141414"
      fontFamily="'Plus Jakarta Sans', Arial, sans-serif"
      fontSize="34"
      fontWeight="700"
      letterSpacing="4.5"
    >
      MONTRELIYA
    </text>
  </svg>
);
