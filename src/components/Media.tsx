import { useEffect, useState, type CSSProperties } from 'react';
import { service } from '../lib/services';
import type { ServiceId } from '../types';

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

/** Generated title art for anything without an image: a midnight gradient keyed to the name. */
export function Art({ name }: { name: string }) {
  const h = hash(name);
  const hue = 225 + (h % 80); // blue through violet
  const style = { '--art-a': `hsl(${hue} 70% 22%)`, '--art-b': `hsl(${hue + 45} 75% 9%)` } as CSSProperties;
  return (
    <div className="art" style={style} aria-hidden="true">
      <span>{name}</span>
    </div>
  );
}

/**
 * An image that degrades gracefully: `src`, then `fallback`, then generated art.
 * YouTube answers a missing thumbnail with a tiny grey placeholder rather than an error,
 * so anything that loads at 120px wide or less counts as missing too.
 */
export function Thumb({ src, fallback, name }: { src?: string; fallback?: string; name: string }) {
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [src, fallback]);

  const sources = [src, fallback].filter((s): s is string => !!s);
  const current = sources[failed];
  if (!current) return <Art name={name} />;
  return (
    <img
      className="thumb"
      src={current}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed((n) => n + 1)}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth <= 120) setFailed((n) => n + 1);
      }}
    />
  );
}

export function Badge({ color, children }: { color: string; children: string }) {
  return (
    <span className="badge">
      <i style={{ background: color }} />
      {children}
    </span>
  );
}

export function ServiceBadge({ id }: { id: ServiceId }) {
  const def = service(id);
  return <Badge color={def.color}>{def.name}</Badge>;
}
