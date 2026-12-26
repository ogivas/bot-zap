export interface BrowserEnvironmentWarning {
  isInAppBrowser: boolean;
  inAppName: string;
  isIosSafari: boolean;
  isPrivateBrowsingSuspected: boolean;
}

export function detectBrowserEnvironment(): BrowserEnvironmentWarning {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isInAppBrowser: false,
      inAppName: '',
      isIosSafari: false,
      isPrivateBrowsingSuspected: false,
    };
  }

  const ua = navigator.userAgent || '';

  // Detect embedded in-app webviews where Google Sign-In blocks popups
  let inAppName = '';
  if (/WhatsApp/i.test(ua)) inAppName = 'WhatsApp';
  else if (/Instagram/i.test(ua)) inAppName = 'Instagram';
  else if (/FBAN|FBAV|FB_IAB/i.test(ua)) inAppName = 'Facebook';
  else if (/musical_ly|TikTok|BytedanceWebview/i.test(ua)) inAppName = 'TikTok';
  else if (/Line\//i.test(ua)) inAppName = 'LINE';
  else if (/; wv\)/i.test(ua)) inAppName = 'navegador interno do aplicativo';

  const isInAppBrowser = Boolean(inAppName);

  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome/i.test(ua);
  const isIosSafari = isIos && isSafari && !isInAppBrowser;

  let isPrivateBrowsingSuspected = false;
  try {
    const testKey = '__atendezap_storage_test__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
  } catch {
    isPrivateBrowsingSuspected = true;
  }

  return {
    isInAppBrowser,
    inAppName,
    isIosSafari,
    isPrivateBrowsingSuspected,
  };
}
