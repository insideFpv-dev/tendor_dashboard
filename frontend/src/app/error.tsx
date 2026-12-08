'use client';

/** A page crashed: show what went wrong (instead of Next's blank "Application error") and let the user retry. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card" role="alert" style={{ maxWidth: 760 }}>
      <h2>This page couldn&apos;t load</h2>
      <p className="muted" style={{ marginTop: 0 }}>Send this message to whoever looks after the dashboard:</p>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, background: 'var(--surface-2)', padding: 12, borderRadius: 6, overflow: 'auto' }}>
        {error.message}
        {error.stack ? `\n\n${error.stack.split('\n').slice(0, 6).join('\n')}` : ''}
        {error.digest ? `\n\ndigest: ${error.digest}` : ''}
      </pre>
      <div className="row end">
        <button type="button" className="btn" onClick={() => window.location.reload()}>Reload</button>
        <button type="button" className="btn pri" onClick={reset}>Try again</button>
      </div>
    </div>
  );
}
