export async function parseApiJsonResponse<T = any>(response: Response, endpointLabel = 'API'): Promise<T> {
  const rawText = await response.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (response.status === 404 || /the page could not be found/i.test(rawText)) {
      throw new Error(
        `Endpoint ${endpointLabel} tidak ditemukan (HTTP 404). Pastikan backend API ikut ter-deploy (di Vercel gunakan api/index.ts + vercel.json; di server Node jalankan "npm run start", bukan hosting statis saja).`
      );
    }
    const preview = rawText.replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      `Server ${endpointLabel} mengembalikan respons bukan JSON (HTTP ${response.status}): ${preview || response.statusText}`
    );
  }
}
