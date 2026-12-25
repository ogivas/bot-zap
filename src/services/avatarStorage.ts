const STORAGE_PREFIX = 'atendezap_profile_avatar_v1_';

export function loadProfileAvatar(ownerId: string): string | null {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${ownerId}`);
  } catch {
    return null;
  }
}

export function saveProfileAvatar(ownerId: string, dataUrl: string | null): void {
  try {
    const key = `${STORAGE_PREFIX}${ownerId}`;
    if (!dataUrl) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, dataUrl);
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Center-crops and compresses an uploaded image file into a crisp 192x192 JPEG data URL
 * so profile photos load instantaneously across WhatsApp bubbles and voice notes.
 */
export function processAvatarImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('A imagem deve ter no máximo 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem não suportado pelo navegador.'));
      img.onload = () => {
        const size = 192;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível processar a imagem.'));
          return;
        }

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        resolve(dataUrl);
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}
