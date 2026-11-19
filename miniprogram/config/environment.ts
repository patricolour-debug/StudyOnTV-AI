/**
 * Environment configuration. Keep API URLs out of page/event handlers.
 *
 * Development can use the Mac backend through the WeChat DevTools proxy or a
 * LAN address. Trial/release require an HTTPS domain configured in the WeChat
 * platform; set RELEASE_API_BASE_URL before creating a trial/release build.
 */
const DEVELOPMENT_API_BASE_URL = 'http://127.0.0.1:3000/api/v1';

// Intentionally empty: do not ship a fake production domain. Configure the
// actual HTTPS test/production domain in the deployment profile.
const RELEASE_API_BASE_URL = '';

export interface EnvironmentConfig {
  apiBaseUrl: string;
  envVersion: 'develop' | 'trial' | 'release';
}

export function getEnvironmentConfig(): EnvironmentConfig {
  const envVersion = wx.getAccountInfoSync().miniProgram.envVersion;
  if (envVersion === 'develop') {
    return { apiBaseUrl: DEVELOPMENT_API_BASE_URL, envVersion };
  }
  if (!RELEASE_API_BASE_URL.startsWith('https://')) {
    throw new Error('小程序 API 地址未配置，请配置 HTTPS 测试/生产域名');
  }
  return { apiBaseUrl: RELEASE_API_BASE_URL, envVersion };
}

export function getApiBaseUrl(): string {
  return getEnvironmentConfig().apiBaseUrl;
}
