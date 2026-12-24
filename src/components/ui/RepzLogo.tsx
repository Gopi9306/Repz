import React from 'react';
import repzLogoImg from '../../assets/repz-logo.png';

export type RepzLogoVariant = 'login' | 'sidebar' | 'header' | 'splash' | 'icon';

interface RepzLogoProps {
  variant?: RepzLogoVariant;
  alt?: string;
  className?: string;
}

const VARIANT_CLASSES: Record<RepzLogoVariant, string> = {
  login: 'repz-logo-login',
  sidebar: 'repz-logo-sidebar',
  header: 'repz-logo-header',
  splash: 'repz-logo-splash',
  icon: 'repz-logo-icon',
};

/**
 * Single reusable official Repz logo component preserving original aspect ratio and transparency.
 */
export const RepzLogo: React.FC<RepzLogoProps> = ({
  variant = 'header',
  alt = 'Repz Official Logo',
  className = '',
}) => {
  return (
    <img
      src={repzLogoImg}
      alt={alt}
      width={360}
      height={360}
      decoding="async"
      draggable={false}
      className={`repz-logo ${VARIANT_CLASSES[variant]} ${className}`.trim()}
    />
  );
};
