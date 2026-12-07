export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('無法讀取檔案位元組'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export interface SaveFileResult {
  via: 'android-bridge' | 'browser-download';
  fileName: string;
}

/**
 * Exports a Blob either through Android WebView Bridge (`window.AndroidBridge.saveFile`)
 * when packaged as an APK, or via standard browser Blob download.
 */
export async function exportBlobFile(blob: Blob, fileName: string): Promise<SaveFileResult> {
  const mimeType = blob.type || 'application/octet-stream';

  if (typeof window !== 'undefined' && typeof window.AndroidBridge?.saveFile === 'function') {
    try {
      const base64 = await blobToBase64(blob);
      const res = window.AndroidBridge.saveFile(fileName, mimeType, base64);
      if (res !== false) {
        return { via: 'android-bridge', fileName };
      }
    } catch {
      // Fall through to browser download if bridge call throws
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { via: 'browser-download', fileName };
}

export async function exportTextFile(
  content: string,
  fileName: string,
  mimeType = 'text/plain;charset=utf-8'
): Promise<SaveFileResult> {
  // Include UTF-8 BOM for better compatibility on Windows/Android subtitle players
  const blob = new Blob(['\uFEFF', content], { type: mimeType });
  return exportBlobFile(blob, fileName);
}
