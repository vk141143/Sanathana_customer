import React, { useState } from 'react';
import { Flower2 } from 'lucide-react';

/** Try the track, then its album, then the decorative fallback. */
export function MeditationArtwork({ src, fallback, className = '' }: {
  src?: string | null; fallback?: string | null; className?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const image = [src, fallback].find(url => url && !failed.includes(url));
  return <span className={`meditation-artwork ${className}`}>
    <Flower2 aria-hidden="true" size={36} />
    {image && <img src={image} alt="" loading="lazy" onError={() => setFailed(previous => [...previous, image])} />}
  </span>;
}

export function MeditationSkeleton({ label }: { label: string }) {
  return <div className="meditation-skeleton-list" role="status" aria-label={label}>
    <span className="sr-only">{label}</span>
    {[0, 1, 2, 3].map(item => <div className="meditation-skeleton" key={item} aria-hidden="true"><i /><span /><b /></div>)}
  </div>;
}
