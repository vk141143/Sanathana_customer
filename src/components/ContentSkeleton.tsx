import React from 'react';

/** Local placeholders only: callers own the request, error and retry state. */
export function ContentSkeleton({ kind = 'cards' }: { kind?: 'cards' | 'tracks' | 'profile' | 'quote' | 'albums' }) {
  return <div role="status" aria-label="Loading content" className={`content-skeleton content-skeleton-${kind}`}>
    <span className="sr-only">Loading content</span>
    {kind === 'profile' && <div className="skeleton-avatar" aria-hidden="true" />}
    {Array.from({ length: kind === 'quote' ? 3 : 4 }, (_, index) => <div className="skeleton-row" key={index} aria-hidden="true">
      {kind !== 'quote' && <div className="skeleton-art" />}
      <div className="skeleton-lines"><div /><div /><div /></div>
    </div>)}
  </div>;
}
