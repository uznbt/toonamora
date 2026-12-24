import { loadServiceAccount, getAccessToken, sendMessage, loadWebPushDispatcher } from './fcm.mjs';

// Sends one data-only FCM message to the release topic. Data-only keeps the
// notification under the app's control: ToonAmoraMessagingService picks the
// channel, the grouping, and the tap target. Browser web push installations
// subscribed to the same topic receive their own per-FID message.
const account = loadServiceAccount();
if (!account) {
  console.log('::warning::FIREBASE_SERVICE_ACCOUNT belum diisi; notifikasi push dilewati.');
  process.exit(0);
}

const tag = process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || '';
const version = tag.replace(/^v/, '') || 'baru';
const title = process.env.FCM_TITLE || `ToonAmora v${version} tersedia`;
const body = process.env.FCM_BODY
  || 'Versi baru sudah bisa dipasang. Ketuk untuk membuka Pengaturan > Pembaruan.';
const topic = process.env.FCM_TOPIC || 'toonamora-release';
const url = process.env.FCM_URL || 'https://toonamora.my.id/settings';
const kind = process.env.FCM_KIND || 'release';
const data = { kind, title, body, url };

const accessToken = await getAccessToken(account);
const webPush = await loadWebPushDispatcher(account, accessToken);
const result = await sendMessage(account, accessToken, {
  topic,
  data,
  android: { priority: 'high' },
});
console.log(`Notifikasi ${tag || version} terkirim ke ${topic}: ${result}`);

if (webPush) {
  const web = await webPush.send([topic], {
    data: { ...data, tag: `toonamora-${kind}-${version}` },
    webpush: { headers: { Urgency: 'high', TTL: '86400' } },
  });
  console.log(
    `Web push ${tag || version}: ${web.sent}/${web.targets} terkirim` +
    ` (gagal ${web.failed}, dipangkas ${web.pruned}).`,
  );
}
