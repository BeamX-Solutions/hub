'use client';

/** Opens the browser's print dialog, where "Save as PDF" is one of the options. Hidden in the printout. */
export function PrintButton({ label = 'Print or save as PDF' }: { label?: string }) {
  return <button type="button" className="btn btn--ghost no-print" onClick={() => window.print()}>{label}</button>;
}
