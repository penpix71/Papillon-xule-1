// Display helpers. Money is shown in Uganda shillings with no decimals.

export function ugx(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return 'UGX ' + Number(value).toLocaleString('en-UG', { maximumFractionDigits: 0 });
}

export function shortDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value.length <= 10 ? `${value}T00:00:00` : value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Today's date as YYYY-MM-DD in the device's own time zone.
export function todayIso(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function errorMessage(e: any): string {
  const m = e?.data?.message ?? e?.response?._data?.message ?? e?.message ?? 'Something went wrong. Try again.';
  return Array.isArray(m) ? m.join('; ') : String(m);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
