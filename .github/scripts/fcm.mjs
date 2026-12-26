import { createHash, createPrivateKey, createSign, randomBytes, sign } from 'node:crypto';

/** Reads the Firebase service account secret and validates its key fields. */
export function loadServiceAccount() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;
  const account = JSON.parse(raw);
  if (!account.project_id || !account.client_email || !account.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT tidak memuat project_id, client_email, atau private_key.');
  }
  return account;
}

/** Exchanges the service account for a short-lived FCM access token. */
export async function getAccessToken(account) {
  const base64url = (value) => Buffer.from(value).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key);
  const assertion = `${unsigned}.${signature.toString('base64url')}`;

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`OAuth gagal (${response.status}): ${await response.text()}`);
  }
  const { access_token: accessToken } = await response.json();
  return accessToken;
}

/** Sends one FCM message and returns the upstream message name. */
export async function sendMessage(account, accessToken, message) {
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message }),
    },
  );
  const result = await response.text();
  if (!response.ok) {
    const error = new Error(`FCM gagal (${response.status}): ${result}`);
    error.status = response.status;
    error.body = result;
    throw error;
  }
  return result;
}

const PUSH_API_BASE = (process.env.TOONAMORA_API_BASE || 'https://toonamora.my.id').replace(/\/+$/, '');

/** Loads the Ed25519 private key used to sign push admin API requests. */
export function loadPushAdminKey() {
  const raw = (process.env.PUSH_API_PRIVATE_KEY || '').trim();
  if (!raw) return null;
  const pem = raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
  try {
    return createPrivateKey(pem);
  } catch (error) {
    throw new Error(`PUSH_API_PRIVATE_KEY tidak valid: ${error.message}`);
  }
}

function signedPushHeaders(key, method, path, bodyText) {
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = randomBytes(18).toString('base64url');
  const bodyHash = createHash('sha256').update(bodyText ?? '', 'utf8').digest('hex');
  const message = `${timestamp}\n${nonce}\n${method}\n${path}\n${bodyHash}`;
  const signature = sign(null, Buffer.from(message), key).toString('base64');
  return {
    'x-toonamora-timestamp': String(timestamp),
    'x-toonamora-nonce': nonce,
    'x-toonamora-signature': signature,
  };
}

async function pushAdminRequest(path, method, body, key) {
  const bodyText = body === undefined ? undefined : JSON.stringify(body);
  const headers = signedPushHeaders(key, method, path, bodyText);
  if (bodyText !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${PUSH_API_BASE}${path}`, {
    method,
    headers,
    body: bodyText,
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`API push gagal (${response.status}): ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : {};
}

/** Reads every browser FID subscription with its selected topics. */
export async function fetchWebPushSubscriptions(key) {
  const data = await pushAdminRequest('/api/push/subscriptions', 'GET', undefined, key);
  const list = Array.isArray(data?.subscriptions) ? data.subscriptions : [];
  return list
    .filter((item) => typeof item?.fid === 'string' && Array.isArray(item.topics))
    .map((item) => ({
      fid: item.fid,
      topics: item.topics.filter((topic) => typeof topic === 'string'),
    }));
}

/** Removes FIDs that FCM reported as unregistered. */
export async function pruneWebPushSubscriptions(fids, key) {
  if (!fids.length) return 0;
  const data = await pushAdminRequest('/api/push/prune', 'POST', { fids }, key);
  return Number(data?.removed) || 0;
}

function shouldPruneTarget(error) {
  const text = `${error?.body || ''} ${error?.message || ''}`;
  return /UNREGISTERED/.test(text) || error?.status === 404;
}

/** Sends one data-only message to each FID, pruning dead installations. */
export async function sendMessageToFids(account, accessToken, fids, message) {
  const targets = [...new Set(fids.filter((fid) => typeof fid === 'string' && fid))];
  const result = { sent: 0, failed: 0, pruned: [] };
  if (!targets.length) return result;
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const fid = targets[cursor];
      cursor += 1;
      try {
        await sendMessage(account, accessToken, { ...message, fid });
        result.sent += 1;
      } catch (error) {
        result.failed += 1;
        if (shouldPruneTarget(error)) {
          result.pruned.push(fid);
        } else {
          console.log(`::warning::Gagal kirim web push ke ${fid.slice(0, 8)}…: ${error.message}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, targets.length) }, worker));
  return result;
}

/**
 * Loads the web push subscription list once and exposes topic-targeted sends.
 * Missing server config never blocks the Android topic send.
 */
export async function loadWebPushDispatcher(account, accessToken) {
  let key;
  try {
    key = loadPushAdminKey();
  } catch (error) {
    console.log(`::warning::${error.message}; web push dilewati.`);
    return null;
  }
  if (!key) {
    console.log('::warning::PUSH_API_PRIVATE_KEY belum diisi; web push dilewati.');
    return null;
  }
  let subscriptions;
  try {
    subscriptions = await fetchWebPushSubscriptions(key);
  } catch (error) {
    console.log(`::warning::Langganan web push gagal dibaca (${error.message}); web push dilewati.`);
    return null;
  }
  const targets = new Map();
  for (const subscription of subscriptions) {
    targets.set(subscription.fid, new Set(subscription.topics));
  }
  console.log(`Web push: ${targets.size} perangkat terdaftar.`);
  return {
    fidsForTopics(topics) {
      const wanted = new Set(Array.isArray(topics) ? topics : [topics]);
      const fids = [];
      for (const [fid, subscribed] of targets) {
        for (const topic of wanted) {
          if (subscribed.has(topic)) {
            fids.push(fid);
            break;
          }
        }
      }
      return fids;
    },
    async send(topics, message) {
      const fids = this.fidsForTopics(topics);
      if (!fids.length) return { targets: 0, sent: 0, failed: 0, pruned: 0 };
      const result = await sendMessageToFids(account, accessToken, fids, message);
      if (result.pruned.length) {
        try {
          await pruneWebPushSubscriptions(result.pruned, key);
        } catch (error) {
          console.log(`::warning::Gagal memangkas langganan web push: ${error.message}`);
        }
        for (const fid of result.pruned) targets.delete(fid);
      }
      return {
        targets: fids.length,
        sent: result.sent,
        failed: result.failed,
        pruned: result.pruned.length,
      };
    },
  };
}
