/** The button part (brand/style.md: primary flat orange, secondary tinted, ghost). Its own file so a component that
 * needs only buttons doesn't ship the rest of parts.tsx. Styles: components/ui/hx.css (.hx-btn). */
import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'md' | 'sm' | 'icon';
  icon?: LucideIcon;
  /** Shows a spinner and blocks clicks while an action runs. */
  loading?: boolean;
};
export function Button({ variant = 'secondary', size = 'md', icon: Icon, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={['hx-btn', variant !== 'secondary' && `hx-btn--${variant}`, size !== 'md' && `hx-btn--${size}`, className].filter(Boolean).join(' ')}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <LoaderCircle className="hx-spin" aria-hidden="true" /> : Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

