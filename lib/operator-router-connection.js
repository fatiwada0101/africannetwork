import { escapeRouterOsString } from './zero-touch-onboarding.js';

export function operatorConnectionScript(origin, key, voucherSync = true) {
  const url = new URL('/api/onboarding/operator-heartbeat', origin);
  if (url.protocol !== 'https:') throw new Error('Router connection requires an HTTPS site.');
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid router connection key.');
  const fetch = `/tool fetch url="${escapeRouterOsString(url.href)}" http-method=post http-header-field="X-Operator-Router-Key:${key}" check-certificate=yes output=none`;
  const voucherUrl = escapeRouterOsString(new URL('/api/onboarding/operator-vouchers', url).href);
  const sync = `/tool fetch url="${voucherUrl}" http-method=post http-header-field="Content-Type:application/json,X-Operator-Router-Key:${key}" check-certificate=yes`;
  const policy = voucherSync ? 'read,write,test,ftp' : 'read,test,ftp';
  return [
    '# African Network owner connection. Paste this entire block into a RouterOS v7 terminal.',
    '{',
    '  :foreach item in=[/system scheduler find where name="african-network-owner-heartbeat"] do={ /system scheduler remove $item }',
    '  :foreach item in=[/system script find where name="african-network-owner-heartbeat"] do={ /system script remove $item }',
    `  /system script add name="african-network-owner-heartbeat" policy=${policy} source={`,
    '    :if ([/system script job print count-only where script="african-network-owner-heartbeat"] > 1) do={ :return }',
    `    ${fetch}`,
    ...(voucherSync ? [
    `    :local response [${sync} http-data="{}" output=user as-value]`,
    '    :local batch [:deserialize from=json options=json.no-string-conversion value=($response->"data")]',
    '    :local batchId ($batch->"id")',
    '    :if ([:len $batchId] > 0) do={',
    '      :local result "ready"',
    '      :local marker ("AN batch " . $batchId)',
    '      :if ([:len [/ip hotspot find where disabled=no]] = 0) do={',
    '        :set result "hotspot_required"',
    '      } else={',
    '        :do {',
    '          :foreach code in=($batch->"codes") do={',
    '            :local existing [/ip hotspot user find where name=$code]',
    '            :if ([:len $existing] = 0) do={',
    '              /ip hotspot user add name=$code password=$code profile=default limit-uptime=[:totime (($batch->"seconds") . "s")] limit-bytes-total=($batch->"bytes") comment=$marker',
    '            } else={',
    '              :if ([/ip hotspot user get [:pick $existing 0] comment] != $marker) do={ :error "Voucher already exists" }',
    '            }',
    '          }',
    '        } on-error={ :set result "voucher_failed" }',
    '      }',
    '      :local receipt [:serialize to=json value={"batch"=$batchId; "result"=$result}]',
    `      ${sync} http-data=$receipt output=none`,
    '    }',
    ] : []),
    '  }',
    `  /system scheduler add name="african-network-owner-heartbeat" interval=2m on-event="/system script run african-network-owner-heartbeat" policy=${policy}`,
    '  /system script run african-network-owner-heartbeat',
    '}',
  ].join('\n');
}
