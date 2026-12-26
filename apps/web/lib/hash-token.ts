/** Reads a secret token that arrives after "#", which browsers never send to a
 *  server. It is taken out of the address bar and kept for this tab, so a reload
 *  works. Also runs when a second link is opened in the same tab. */
export function takeHashToken(store: string, onToken: (token: string | null) => void): () => void {
  const read = () => {
    const fromLink = window.location.hash.slice(1);
    if (fromLink) {
      sessionStorage.setItem(store, fromLink);
      window.history.replaceState(null, '', window.location.pathname);
    }
    onToken(sessionStorage.getItem(store));
  };
  read();
  const onHash = () => { if (window.location.hash.length > 1) read(); };
  window.addEventListener('hashchange', onHash);
  return () => window.removeEventListener('hashchange', onHash);
}
