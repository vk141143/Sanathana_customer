import React, { Component, Suspense, type ReactNode } from 'react';
import { ContentSkeleton } from './ContentSkeleton';

class ContentError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div role="alert" className="p-6 text-center">
      <p>This page could not load. Please try again.</p>
      <button onClick={() => window.location.reload()}>Retry</button>
    </div> : this.props.children;
  }
}

export function PageContentBoundary({ page, children }: { page: string; children: ReactNode }) {
  return <ContentError key={page}><Suspense fallback={<div className="tablet-page max-w-md mx-auto px-5 pt-24 pb-28">
    <ContentSkeleton kind={page === 'profile' ? 'profile' : page === 'pravachanalu' ? 'tracks' : 'cards'} />
  </div>}>{children}</Suspense></ContentError>;
}
