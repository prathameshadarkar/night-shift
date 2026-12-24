'use client';

// Share opens the phone's own share sheet, with the message and link already
// written. The student picks the chat and presses send herself. Where there is no
// share sheet (most laptops), it opens WhatsApp with the same message instead.
// Night Shift never sends anything into WhatsApp or Messages on its own.
export function ShareButton({ text, url, whatsapp }: { text: string; url: string; whatsapp: string }) {
  const share = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        return;
      } catch (err) {
        // Closing the share sheet is not an error.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    window.location.href = whatsapp;
  };
  return (
    <button type="button" className="btn btn-sky" onClick={share}>
      Share
    </button>
  );
}
