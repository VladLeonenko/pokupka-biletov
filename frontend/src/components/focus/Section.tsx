import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

type HeadingProps = {
  icon: IconName;
  title: string;
  detail?: ReactNode;
  children?: ReactNode;
};

export function SectionHeading({ icon, title, detail, children }: HeadingProps) {
  return (
    <div className="bvHeading">
      <div className="bvIdentity">
        <span className="bvSymbol"><Icon name={icon} /></span>
        <div>
          <h1 className="bvTitle">{title}</h1>
          {detail != null && <div className="bvDetail">{detail}</div>}
        </div>
      </div>
      {children && <div className="bvActions">{children}</div>}
    </div>
  );
}

// Keep edits, filters and the current router URL intact when jumping within a form.
export function SectionLinks({ links }: { links: Record<string, string> }) {
  return (
    <nav className="bvLinks" aria-label="На этой странице">
      {Object.entries(links).map(([id, label]) => (
        <button type="button" key={id} onClick={() => {
          const target = document.getElementById(id);
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: 'start' });
        }}>{label}</button>
      ))}
    </nav>
  );
}

export function FormPanel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div id={id} role="group" aria-label={title} tabIndex={-1} className="bvPanel">
      <h2 className="bvSubheading">{title}</h2>
      {children}
    </div>
  );
}
