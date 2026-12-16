import { useEffect, useState } from 'react';
import type { Role } from '../types';

export function getInitials(name?: string): string {
  const cleaned = (name || 'U').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function isDisplayableAvatarUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^(https?:\/\/|\/|blob:)/i.test(url.trim());
}

interface UserAvatarProps {
  name?: string;
  avatar?: string | null;
  role?: Role | string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  alt?: string;
  ariaHidden?: boolean;
}

export function UserAvatar({
  name,
  avatar,
  role,
  size = 'md',
  className = '',
  alt = '',
  ariaHidden,
}: UserAvatarProps) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [avatar]);

  const showImg = !broken && isDisplayableAvatarUrl(avatar);
  const roleClass = role ? `role-${role.toLowerCase()}` : '';
  const classes = ['fb-avatar', size, roleClass, className].filter(Boolean).join(' ');

  return (
    <span className={classes} aria-hidden={ariaHidden}>
      {showImg ? (
        <img
          src={avatar!.trim()}
          alt={alt}
          className="fb-avatar-img"
          onError={() => setBroken(true)}
        />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
