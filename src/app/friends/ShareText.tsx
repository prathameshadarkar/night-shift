'use client';

// Shares a message and nothing else: no address is attached, so the page she is
// looking at can never be shared by accident. It opens the phone's own share sheet;
// where there is none (most laptops) it opens WhatsApp with the same message.
// She picks the chat and presses send herself.
export function ShareText({ text, whatsapp, label }: { text: string; whatsapp: string; label: string }) {
  const share = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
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
      {label}
    </button>
  );
}
