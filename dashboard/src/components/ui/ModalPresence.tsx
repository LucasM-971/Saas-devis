import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Conserve le dernier contenu pendant sa sortie, même si le parent a déjà effacé les données.
export function ModalPresence({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(children);
  if (children && children !== last) setLast(children);

  const closing = !children && !!last;
  useLayoutEffect(() => {
    if (!closing) return;
    const panel = root.current?.querySelector<HTMLElement>('.modal-panel');
    const transitions = panel?.getAnimations?.() ?? [];
    if (!transitions.length) {
      setLast(null);
      return;
    }
    let cancelled = false;
    Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setLast(null);
    });
    return () => {
      cancelled = true;
    };
  }, [closing]);

  if (!children && !last) return null;
  return (
    <div ref={root} className="modal-presence contents" inert={closing}>
      {children || last}
    </div>
  );
}
