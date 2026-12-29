import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAsync, useSeen } from '../lib/hooks';
import type { Title } from '../types';
import { TitleCard } from './Cards';
import { Icon } from './Icon';

interface RowProps {
  title: string;
  /** Small grey line under the heading. */
  hint?: string;
  /** Button(s) on the right of the heading. */
  action?: ReactNode;
  loading?: boolean;
  error?: string;
  children?: ReactNode;
}

/** A horizontally scrolling shelf of cards. Renders nothing when it has nothing to show. */
export function Row({ title, hint, action, loading, error, children }: RowProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const count = Children.count(children);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, count, loading]);

  if (!loading && !error && count === 0) return null;

  const page = (direction: 1 | -1) => {
    const el = scroller.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <section className="row">
      <header className="row-head">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </header>
      {error ? (
        <p className="row-error">{error}</p>
      ) : (
        <div className="row-body">
          {!edge.start && (
            <button type="button" className="row-arrow is-left" aria-label="Scroll back" onClick={() => page(-1)}>
              <Icon name="left" size={22} />
            </button>
          )}
          <div className="row-scroller" ref={scroller} onScroll={measure}>
            {count > 0
              ? children
              : Array.from({ length: 6 }, (_, i) => <div key={i} className="card is-skeleton" aria-hidden="true" />)}
          </div>
          {!edge.end && (
            <button type="button" className="row-arrow is-right" aria-label="Scroll forward" onClick={() => page(1)}>
              <Icon name="right" size={22} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** A shelf of titles that loads itself the first time it scrolls into view. */
export function TitleRow({
  title,
  hint,
  load,
  deps,
}: {
  title: string;
  hint?: string;
  load: () => Promise<Title[]>;
  deps: unknown[];
}) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const { data, loading, error } = useAsync(load, deps, seen);
  const done = seen && !loading;
  if (done && !error && !data?.length) return null;
  return (
    <div ref={ref}>
      <Row title={title} hint={hint} loading={!done} error={error?.message}>
        {data?.map((t) => <TitleCard key={t.key} title={t} />)}
      </Row>
    </div>
  );
}

/** A wrapping grid of cards, for search results and My List. */
export function Grid({ children }: { children: ReactNode }) {
  return <div className="grid">{children}</div>;
}
