import React from 'react';

export type ControllerButtonType = 
  | 'A' | 'B' | 'X' | 'Y' 
  | 'LB' | 'RB' | 'LT' | 'RT' 
  | 'L3' | 'R3' | 'LS' | 'RS'
  | 'View' | 'Back' | 'Menu' | 'Start' 
  | 'Guide' | 'ROG' | 'Armoury'
  | 'DPad' | 'DPad-Left' | 'DPad-Right' | 'DPad-Up' | 'DPad-Down';

interface ControllerBadgeProps {
  button: ControllerButtonType;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const ControllerBadge: React.FC<ControllerBadgeProps> = ({
  button,
  size = 'md',
  className = '',
}) => {
  const sizeClasses = {
    sm: 'w-4 h-4 text-[9px]',
    md: 'w-[18px] h-[18px] text-[10px]',
    lg: 'w-[22px] h-[22px] text-[11px]',
  };

  const pillSizeClasses = {
    sm: 'h-4 px-1 text-[8.5px]',
    md: 'h-[18px] px-1.5 text-[9.5px]',
    lg: 'h-[22px] px-2 text-[10.5px]',
  };

  // Face Buttons (A, B, X, Y) - Clean console keycap badges matching system design
  if (button === 'A') {
    return (
      <span
        className={`inline-flex items-center justify-center font-black rounded-full select-none bg-white/[0.14] text-white border border-white/[0.22] shadow-sm ${sizeClasses[size]} ${className}`}
        title="A Button (Confirm / Select)"
      >
        A
      </span>
    );
  }

  if (button === 'B') {
    return (
      <span
        className={`inline-flex items-center justify-center font-black rounded-full select-none bg-white/[0.14] text-white border border-white/[0.22] shadow-sm ${sizeClasses[size]} ${className}`}
        title="B Button (Back / Cancel)"
      >
        B
      </span>
    );
  }

  if (button === 'X') {
    return (
      <span
        className={`inline-flex items-center justify-center font-black rounded-full select-none bg-white/[0.14] text-white border border-white/[0.22] shadow-sm ${sizeClasses[size]} ${className}`}
        title="X Button (Details)"
      >
        X
      </span>
    );
  }

  if (button === 'Y') {
    return (
      <span
        className={`inline-flex items-center justify-center font-black rounded-full select-none bg-white/[0.14] text-white border border-white/[0.22] shadow-sm ${sizeClasses[size]} ${className}`}
        title="Y Button (Favorite)"
      >
        Y
      </span>
    );
  }

  // Bumpers & Triggers (LB, RB, LT, RT)
  if (button === 'LB' || button === 'RB' || button === 'LT' || button === 'RT') {
    return (
      <span
        className={`inline-flex items-center justify-center font-semibold tracking-tight rounded-md select-none bg-white/[0.08] text-white/90 border border-white/[0.12] ${pillSizeClasses[size]} ${className}`}
      >
        {button}
      </span>
    );
  }

  // View / Back (Overlapping Windows outline)
  if (button === 'View' || button === 'Back') {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full select-none bg-white/[0.08] border border-white/[0.12] text-white/80 ${sizeClasses[size]} ${className}`}
        title="View Button"
      >
        <svg className="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="2" y="2" width="7" height="7" rx="1" />
          <rect x="7" y="7" width="7" height="7" rx="1" />
        </svg>
      </span>
    );
  }

  // Menu / Start (3 horizontal bars)
  if (button === 'Menu' || button === 'Start') {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full select-none bg-white/[0.08] border border-white/[0.12] text-white/80 ${sizeClasses[size]} ${className}`}
        title="Menu Button"
      >
        <svg className="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor">
          <rect x="2.5" y="3.5" width="11" height="1.5" rx="0.75" />
          <rect x="2.5" y="7.25" width="11" height="1.5" rx="0.75" />
          <rect x="2.5" y="11" width="11" height="1.5" rx="0.75" />
        </svg>
      </span>
    );
  }

  // ROG Command Center
  if (button === 'ROG' || button === 'Armoury' || button === 'Guide') {
    return (
      <span
        className={`inline-flex items-center justify-center font-black tracking-wider rounded-md select-none bg-[#ff0033] text-white px-1.5 py-0.5 text-[8.5px] leading-none ${className}`}
        title="ROG Command Center"
      >
        ROG
      </span>
    );
  }

  // D-Pad
  if (button.startsWith('DPad')) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-md select-none bg-white/[0.08] border border-white/[0.12] text-white/80 px-1 py-0.5 text-[8.5px] font-semibold ${className}`}
      >
        DPad
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center justify-center font-mono rounded bg-white/[0.08] border border-white/[0.12] text-white text-[9px] px-1 ${className}`}>
      {button}
    </span>
  );
};
