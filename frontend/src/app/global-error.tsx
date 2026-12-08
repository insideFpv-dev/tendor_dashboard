'use client';

/** The layout itself crashed (menu, top bar): show the error on a plain page. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <h2>The dashboard couldn&apos;t load</h2>
        <p>Send this message to whoever looks after the dashboard:</p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, background: '#f3f3f3', padding: 12, borderRadius: 6 }}>
          {error.message}
          {error.stack ? `\n\n${error.stack.split('\n').slice(0, 6).join('\n')}` : ''}
        </pre>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </body>
    </html>
  );
}
