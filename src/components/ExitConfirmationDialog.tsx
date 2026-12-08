import type { MouseEvent } from 'react';

interface ExitConfirmationDialogProps {
  onCancel: () => void;
  onExit: () => void;
}

export function ExitConfirmationDialog({ onCancel, onExit }: ExitConfirmationDialogProps) {
  const dismissOutside = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onCancel();
  };

  return <div
    className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
    onMouseDown={dismissOutside}
  >
    <section
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="exit-harived-title"
      aria-describedby="exit-harived-description"
      className="tablet-dialog w-full max-w-sm rounded-2xl border border-[#b99458]/40 bg-[#19120e] p-6 text-center shadow-2xl"
    >
      <h2 id="exit-harived-title" className="font-cinzel text-xl font-semibold text-[#f2c377]">Exit Harived?</h2>
      <p id="exit-harived-description" className="mt-3 text-sm leading-6 text-[#e5e2e1]/80">
        Are you sure you want to leave Harived?
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-[#b99458]/40 px-5 py-2 text-sm text-[#e5e2e1] transition-colors hover:bg-white/5"
        >Cancel</button>
        <button
          type="button"
          onClick={onExit}
          className="rounded-full bg-[#b99458] px-5 py-2 text-sm font-semibold text-[#19120e] transition-colors hover:bg-[#d8b979]"
        >Exit</button>
      </div>
    </section>
  </div>;
}
