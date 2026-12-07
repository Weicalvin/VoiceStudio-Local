import React from 'react';

interface BrandIconProps {
  className?: string;
}

export const BrandIcon: React.FC<BrandIconProps> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <rect width="36" height="36" rx="10" fill="#131926" />
    <rect
      x="0.75"
      y="0.75"
      width="34.5"
      height="34.5"
      rx="9.25"
      stroke="#2DD4BF"
      strokeOpacity="0.32"
      strokeWidth="1.5"
    />
    <rect x="7.5" y="15" width="2.6" height="6" rx="1.3" fill="#2DD4BF" fillOpacity="0.55" />
    <rect x="12" y="11" width="2.6" height="14" rx="1.3" fill="#2DD4BF" fillOpacity="0.82" />
    <rect x="16.7" y="7.2" width="2.6" height="21.6" rx="1.3" fill="#2DD4BF" />
    <rect x="21.4" y="11.8" width="2.6" height="12.4" rx="1.3" fill="#38BDF8" />
    <rect x="25.9" y="14.6" width="2.6" height="6.8" rx="1.3" fill="#38BDF8" fillOpacity="0.62" />
  </svg>
);
