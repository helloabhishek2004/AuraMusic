import type { ComponentProps } from 'react';
import { Glass } from 'glisse';

// Keep real URLs and download attributes in the prerendered HTML.
export function GlassLink({
  primary, className, children, ...link
}: ComponentProps<'a'> & { primary?: boolean }) {
  return (
    <Glass data-theme="dark" interactive className={`aura-link rounded-full ${className ?? ''}`} data-primary={primary}>
      <a
        {...link}
        rel={link.target === '_blank' ? 'noopener noreferrer' : link.rel}
        className="flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold whitespace-nowrap text-white"
      >
        {children}
      </a>
    </Glass>
  );
}
