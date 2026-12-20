/** Same-origin Host API helper. All panel data goes through these routes. */
export async function apiState(project) {
  const query = project ? `?project=${encodeURIComponent(project)}` : '';
  const response = await fetch(`/api/router/state${query}`, {
    headers: { accept: 'application/json' },
  });
  return readResponse(response);
}

/** Upload one composer attachment as raw bytes; the Host stores it in the project sidecar. */
export async function apiUpload(project, file) {
  const query = new URLSearchParams({
    project: String(project ?? ''),
    name: String(file?.name ?? 'file'),
  });
  const response = await fetch(`/api/router/upload?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': file?.type || 'application/octet-stream',
      accept: 'application/json',
    },
    body: file,
  });
  return readResponse(response);
}

export async function apiOp(op, payload = {}) {
  const response = await fetch('/api/router/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ ...payload, op }),
  });
  return readResponse(response);
}

async function readResponse(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    // Keep the status when the carrier answers non-JSON.
  }
  if (!response.ok || body?.ok === false) {
    const error = new Error(body?.error?.message ?? `请求失败（HTTP ${response.status}）`);
    error.code = body?.error?.code ?? `http-${response.status}`;
    error.status = response.status;
    error.details = body?.error?.details;
    throw error;
  }
  return body;
}
