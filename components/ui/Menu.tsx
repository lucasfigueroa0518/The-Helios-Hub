/** The menu part (with icons). Its own file, like Button. Styles: components/ui/hx.css (.hx-menu). */
import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Menu({ children, label }: { children: ReactNode; label: string }) {
  return <div className="hx-menu" role="menu" aria-label={label}>{children}</div>;
}
export function MenuItem({ icon: Icon, danger, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; danger?: boolean; 'data-state'?: string }) {
  return (
    <button type="button" role="menuitem" className={danger ? 'hx-menu__item hx-menu__item--danger' : 'hx-menu__item'} {...rest}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
export const MenuSeparator = () => <div className="hx-menu__sep" role="separator" />;

