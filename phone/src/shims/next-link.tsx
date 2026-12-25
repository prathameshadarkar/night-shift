// A link between screens. A tap is handled inside the app; nothing is loaded from anywhere.
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { router } from '../runtime/router';

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string; replace?: boolean; prefetch?: boolean | null; scroll?: boolean; children?: ReactNode };

export default function Link({ href, replace, prefetch, scroll, onClick, children, ...rest }: Props) {
  // Nothing is fetched ahead of time and the screen switcher handles scrolling, so these two are accepted and unused.
  void prefetch;
  void scroll;
  const tap = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || rest.target === '_blank') return;
    event.preventDefault();
    void router.navigate(href, { replace });
  };
  return (
    <a href={href} onClick={tap} {...rest}>
      {children}
    </a>
  );
}
