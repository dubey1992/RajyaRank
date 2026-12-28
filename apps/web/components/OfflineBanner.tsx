'use client';
import { useEffect, useState } from 'react';

/** A slim banner across the top of the student app while the device has no
 *  network — `navigator.onLine` plus the `online`/`offline` events, not a
 *  failed request, so it shows up front rather than only after something
 *  tries to call the API and fails (OL-10 part 3). */
export function OfflineBanner({ hi }: { hi: boolean }) {
  // Starts online: `navigator.onLine` doesn't exist during SSR, and a wrong
  // first paint of "offline" on an ordinary visit is worse than the one
  // frame it can take to detect a genuinely offline device.
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const check = () => setOffline(!navigator.onLine);
    check();
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    // Belt and suspenders: a real phone's OS fires these events reliably
    // when its radio actually drops, but this is also the thing automated
    // checks exercise (a browser's network-condition emulation flips
    // navigator.onLine without always dispatching the event) — a slow poll
    // catches that case too, at a negligible cost.
    const poll = window.setInterval(check, 2000);
    return () => {
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
      window.clearInterval(poll);
    };
  }, []);

  if (!offline) return null;
  return (
    <p role="status" className="bg-amber-500 px-4 py-2 text-center text-[12px] font-bold text-white">
      {hi ? 'आप ऑफ़लाइन हैं। कुछ सुविधाएँ अभी काम नहीं करेंगी।' : "You're offline. Some features won't work right now."}
    </p>
  );
}
