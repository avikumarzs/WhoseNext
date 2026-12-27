export function getDriveId() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('driveId') || 'default').trim() || 'default';
}

export function getDisplayKey() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('displayKey') || '').trim();
}

export async function apiFetch(url, options = {}, { driveId = 'default', onConflict, onError } = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      'x-drive-id': driveId,
      ...(options.headers || {})
    }
  });

  if (res.status === 401) {
    const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace(`/login?next=${nextUrl}`);
    return null;
  }

  const data = await res.json().catch(() => ({}));

  if (res.status === 409) {
    if (onConflict) await onConflict(data.error || 'This candidate was updated by another coordinator.');
    return null;
  }

  if (!res.ok) {
    if (onError) {
      await onError(data.error || `Request failed (${res.status}).`, res.status);
    }
    return null;
  }

  return { res, data };
}