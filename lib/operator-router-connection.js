import { escapeRouterOsString } from './zero-touch-onboarding.js';

export function operatorConnectionScript(origin, key) {
  const url = new URL('/api/onboarding/operator-heartbeat', origin);
  if (url.protocol !== 'https:') throw new Error('Router connection requires an HTTPS site.');
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid router connection key.');
  const fetch = `/tool fetch url="${escapeRouterOsString(url.href)}" http-method=post http-header-field="X-Operator-Router-Key:${key}" check-certificate=yes output=none`;
  return [
    '# African Network owner connection. Paste this entire block into a RouterOS v7 terminal.',
    '{',
    '  :foreach item in=[/system scheduler find where name="african-network-owner-heartbeat"] do={ /system scheduler remove $item }',
    '  :foreach item in=[/system script find where name="african-network-owner-heartbeat"] do={ /system script remove $item }',
    '  /system script add name="african-network-owner-heartbeat" policy=read,test,ftp source={',
    `    ${fetch}`,
    '  }',
    '  /system scheduler add name="african-network-owner-heartbeat" interval=2m on-event="/system script run african-network-owner-heartbeat" policy=read,test,ftp',
    '  /system script run african-network-owner-heartbeat',
    '}',
  ].join('\n');
}
