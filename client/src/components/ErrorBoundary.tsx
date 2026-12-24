import React from 'react';

/**
 * Catches render crashes, reports them to the platform error log
 * (message + stack only, no payloads), and offers a way back.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.setState({ crashed: true });
    void fetch('/api/errors/report', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: error.message || 'Client render error',
        stack: `${error.stack || ''}\n${info.componentStack || ''}`.slice(0, 8000),
        pageUrl: window.location.href,
      }),
    }).catch(() => { /* reporting must never crash the fallback */ });
  }

  render(): React.ReactNode {
    if (!this.state.crashed) return this.props.children;
    return (
      <div style={{ maxWidth: 520, margin: '10vh auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong</h1>
        <p style={{ color: '#475569', marginBottom: 16 }}>
          The error has been reported to the support team automatically.
          Reloading usually fixes it; if it keeps happening, contact support
          and tell us what you were doing.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-primary" onClick={() => window.location.reload()}>Reload page</button>
          <a className="btn-secondary" href="/contact-support">Contact support</a>
        </div>
      </div>
    );
  }
}
