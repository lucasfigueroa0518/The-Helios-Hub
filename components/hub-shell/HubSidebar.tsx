'use client';

import Image from 'next/image';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ComponentProps } from 'react';

import { HUB_NAV, type HubNavItem } from '@/components/hub-shell/nav';
import { ShellIcon, type ShellIconName } from '@/components/hub-shell/icons';
import { WarmLink } from '@/components/hub-shell/warm-link';
import { useMobileNav } from '@/components/hub-shell/MobileNavContext';

/** On screen, prefetch stays partial. Hover loads the full route, and the click uses that response. */
function MenuLink(props: ComponentProps<typeof WarmLink>) {
  return <WarmLink {...props} />;
}

const STORAGE_KEY = 'helios-hub-sidebar-collapsed';

const ICONS: Record<HubNavItem['id'], ShellIconName> = {
  home: 'home',
  outreach: 'mail',
  reels: 'clapper',
  stories: 'phone',
  explainers: 'grad',
  social: 'grid',
  events: 'cal',
  dashboards: 'dash',
  trello: 'kanban',
  website: 'globe',
};

/** next-auth's client loads only when someone signs out, not on every page. */
function useSignOut() {
  const busy = useRef(false);
  return () => {
    if (busy.current) return;
    busy.current = true;
    void import('next-auth/react')
      .then(({ signOut }) => signOut({ callbackUrl: '/' }))
      .catch(() => { busy.current = false; });
  };
}

function Brand({ size, onClick }: { size: number; onClick?: () => void }) {
  return (
    <MenuLink href="/" onClick={onClick} className="hub-sidebar__brand" aria-label="The Helios Hub">
      <div className="hub-sidebar__logo-wrap">
        <Image src="/trello/helios-logo-sm.png" alt="" width={size} height={size} className="hub-sidebar__logo" priority />
      </div>
      <span className="hub-sidebar__brand-title">Helios Hub</span>
    </MenuLink>
  );
}

export function HubSidebar({ email }: { email: string }) {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ? `?${searchParams.toString()}` : '';
  const [collapsed, setCollapsed] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [mobileExpandedId, setMobileExpandedId] = useState<string | null>(null);
  const signOut = useSignOut();

  const { isOpen, openMobileNav, closeMobileNav } = useMobileNav();

  const initial = email ? email[0].toUpperCase() : 'H';
  const isTrello = pathname.startsWith('/trello');

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isOpen) setMobileExpandedId(null);
  }, [isOpen]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  return (
    <>
      {/* Mobile top header for non-Trello pages */}
      {!isTrello && (
        <header className="hub-mobile-header hx">
          <button type="button" className="hub-mobile-burger" onClick={openMobileNav} aria-label="Open navigation menu">
            <ShellIcon name="menu" size={20} />
          </button>
          <Brand size={20} />
          <div className="hub-sidebar__avatar" aria-hidden="true">{initial}</div>
        </header>
      )}

      {/* Desktop Sidebar (hidden on mobile via CSS @media) */}
      <aside className={`hub-sidebar hx${collapsed ? ' is-collapsed' : ''}`}>
        <div className="hub-sidebar__header">
          {!collapsed && <Brand size={22} />}
          <button
            type="button"
            className="hub-sidebar__collapse"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <ShellIcon name={collapsed ? 'panel' : 'panelClose'} size={15} />
          </button>
        </div>

        <nav className="hub-sidebar__nav" aria-label="Helios Hub">
          {HUB_NAV.map((item) => {
            const active = item.match(pathname);
            const open = Boolean(item.children?.length) && hoverId === item.id;
            return (
              <div
                key={item.id}
                className={`hub-nav-item${active ? ' is-active' : ''}${open ? ' is-open' : ''}${item.children ? ' has-children' : ''}`}
                onMouseEnter={() => item.children && setHoverId(item.id)}
                onMouseLeave={() => setHoverId((current) => (current === item.id ? null : current))}
              >
                <MenuLink href={item.href} className="hub-nav-item__row" eager={item.eager}>
                  <span className="hub-nav-item__icon"><ShellIcon name={ICONS[item.id]} /></span>
                  {!collapsed && (
                    <span className="hub-nav-item__label">
                      {item.label}
                      {item.badge ? <span className="hub-nav-item__badge">{item.badge}</span> : null}
                    </span>
                  )}
                  {item.children && !collapsed && <ShellIcon name="chevron" size={12} className="hub-nav-item__caret" />}
                </MenuLink>
                {item.children && !collapsed && (
                  <div className="hub-nav-item__sub">
                    <div className="hub-nav-item__sub-inner">
                      {item.children.map((child) => (
                        <MenuLink
                          key={child.href}
                          href={child.href}
                          className={`hub-nav-item__sub-link${child.match(pathname, search) ? ' is-active' : ''}`}
                        >
                          {child.label}
                        </MenuLink>
                      ))}
                    </div>
                  </div>
                )}
                {item.children && collapsed && open && (
                  <div className="hub-nav-flyout" role="menu">
                    {item.children.map((child) => (
                      <MenuLink key={child.href} href={child.href} className={child.match(pathname, search) ? 'is-active' : undefined}>
                        {child.label}
                      </MenuLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="hub-sidebar__footer">
          <div className="hub-sidebar__profile-card">
            <div className="hub-sidebar__avatar" aria-hidden="true">{initial}</div>
            {!collapsed && <span className="hub-sidebar__email" title={email}>{email}</span>}
            <button type="button" className="hub-sidebar__signout" aria-label="Sign out" title="Sign out" onClick={signOut}>
              <ShellIcon name="logout" size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile slide-over drawer: always mounted, slid off screen and inert while closed (CSS transitions, no motion library). */}
      <div className={`hub-mobile-drawer hx${isOpen ? ' is-open' : ''}`} inert={!isOpen}>
        <div className="hub-mobile-drawer-overlay" onClick={closeMobileNav} />
        <div className="hub-mobile-drawer-panel" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="hub-mobile-drawer__header">
            <Brand size={22} onClick={closeMobileNav} />
            <button type="button" className="hub-mobile-drawer__close" onClick={closeMobileNav} aria-label="Close navigation menu">
              <ShellIcon name="x" size={18} />
            </button>
          </div>

          <nav className="hub-sidebar__nav" aria-label="Mobile Navigation">
            {HUB_NAV.map((item) => {
              const active = item.match(pathname);
              const open = Boolean(item.children?.length) && mobileExpandedId === item.id;
              return (
                <div
                  key={item.id}
                  className={`hub-nav-item${active ? ' is-active' : ''}${open ? ' is-open' : ''}${item.children ? ' has-children' : ''}`}
                >
                  <MenuLink
                    href={item.href}
                    className="hub-nav-item__row"
                    aria-expanded={item.children ? open : undefined}
                    onClick={(event) => {
                      if (!item.children) {
                        closeMobileNav();
                        return;
                      }
                      event.preventDefault();
                      setMobileExpandedId((current) => (current === item.id ? null : item.id));
                    }}
                  >
                    <span className="hub-nav-item__icon"><ShellIcon name={ICONS[item.id]} size={18} /></span>
                    <span className="hub-nav-item__label">
                      {item.label}
                      {item.badge ? <span className="hub-nav-item__badge">{item.badge}</span> : null}
                    </span>
                    {item.children && <ShellIcon name="chevron" size={14} className="hub-nav-item__caret" />}
                  </MenuLink>
                  {item.children && (
                    <div className="hub-nav-item__sub">
                      <div className="hub-nav-item__sub-inner">
                        {item.children.map((child) => (
                          <MenuLink
                            key={child.href}
                            href={child.href}
                            className={`hub-nav-item__sub-link${child.match(pathname, search) ? ' is-active' : ''}`}
                            onClick={closeMobileNav}
                          >
                            {child.label}
                          </MenuLink>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="hub-sidebar__footer">
            <div className="hub-sidebar__profile-card">
              <div className="hub-sidebar__avatar" aria-hidden="true">{initial}</div>
              <span className="hub-sidebar__email" title={email}>{email}</span>
              <button type="button" className="hub-sidebar__signout" aria-label="Sign out" title="Sign out" onClick={signOut}>
                <ShellIcon name="logout" size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
