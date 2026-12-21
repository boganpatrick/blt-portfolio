"use client";

// Opens the browser's print dialog (where "Save as PDF" lives). Hidden on
// the printed page itself.
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 print:hidden"
    >
      Print / Save as PDF
    </button>
  );
}
