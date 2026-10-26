import { Platform } from 'react-native';

const DEFAULT_API_BASE_URL = 'https://secureloginsystem-ihla.onrender.com';
const LOCAL_WEB_API_BASE_URL = 'http://localhost:3000';

const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const useLocalWebApi =
  !configuredBaseUrl &&
  process.env.NODE_ENV === 'development' &&
  Platform.OS === 'web';
const apiBaseUrl = (configuredBaseUrl || (useLocalWebApi
  ? LOCAL_WEB_API_BASE_URL
  : DEFAULT_API_BASE_URL)).replace(/\/+$/, '');

const isAllowedLocalWebApi =
  useLocalWebApi && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(apiBaseUrl);

if (!apiBaseUrl.startsWith('https://') && !isAllowedLocalWebApi) {
  throw new Error('The mobile API must use HTTPS.');
}

export const API_BASE_URL = apiBaseUrl;
